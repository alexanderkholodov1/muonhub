/**
 * The jobs' access to MuonHub through the Admin SDK (spec 0105). It bypasses the security rules, so
 * every record it writes passes its zod schema here first, and it only ever creates: notifications
 * (each recorded first in the jobs' own ledger, `jobLedger/{id}`, so a notification its person
 * deleted is never sent again) and usage readings. The one exception is
 * `purgeStation`, which removes stations their owner deleted (spec 0106 FR6). The Admin SDK honours the emulator variables
 * (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_DATABASE_EMULATOR_HOST`), which the tests use.
 */
import { applicationDefault, initializeApp, type App } from "firebase-admin/app";
import { getDatabase, type Database } from "firebase-admin/database";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { v2 } from "@muonhub/shared";

export interface JobsStore {
  streams(): Promise<v2.Stream[]>;
  /** `status/{streamId}.lastMinuteTs`: the newest complete minute. */
  lastMinute(streamId: string): Promise<number | undefined>;
  admins(): Promise<string[]>;
  /** Sends the notification unless the ledger has it; true when it was sent now. */
  notify(uid: string, notification: v2.Notification): Promise<boolean>;
  dayMinutes(streamId: string, from: number, to: number): Promise<{ ts: number; n: number }[]>;
  daySummary(streamId: string, day: string): Promise<v2.DaySummary | null>;
  mirrors(): Promise<{ streamId: string; history: boolean }[]>;
  addUsageReading(reading: v2.UsageReading): Promise<void>;
  /** Stations deleted at or before `cutoff` (spec 0106 FR6). */
  deletedStations(cutoff: number): Promise<{ id: string; name: string; deletedAt: number }[]>;
  /** Removes a deleted station with everything recorded under it; false if it is not due. */
  purgeStation(stationId: string, cutoff: number): Promise<boolean>;
}

export interface Target {
  projectId: string;
  /** The Realtime Database URL, as the web and agent configuration give it. */
  databaseURL: string;
}

export function connect(target: Target, appName = "muonhub-jobs"): App {
  // Against the emulators the Admin SDK needs no identity (and none must be looked for).
  const emulated = process.env["FIRESTORE_EMULATOR_HOST"] !== undefined;
  return initializeApp(
    emulated ? target : { ...target, credential: applicationDefault() },
    appName,
  );
}

/** Realtime Database nodes holding a stream's data, by stream id. */
const SERIES = [
  "minutes",
  "live",
  "status",
  "statusPublic",
  "sampledMinutes",
  "seismicEvents",
] as const;

/** ALREADY_EXISTS from Firestore (gRPC code 6). */
const alreadyExists = (error: unknown): boolean => (error as { code?: unknown }).code === 6;

export function adminStore(app: App): JobsStore {
  const fs: Firestore = getFirestore(app);
  const db: Database = getDatabase(app);
  return {
    async streams() {
      const snap = await fs.collection("streams").get();
      return snap.docs.flatMap((d) => {
        const s = v2.StreamSchema.safeParse(d.data());
        return s.success ? [s.data] : [];
      });
    },
    async lastMinute(streamId) {
      const v: unknown = (await db.ref(`status/${streamId}/lastMinuteTs`).get()).val();
      return typeof v === "number" ? v : undefined;
    },
    async admins() {
      return (await fs.collection("admins").get()).docs.map((d) => d.id);
    },
    async notify(uid, input) {
      const n = v2.NotificationSchema.parse(input);
      v2.UidSchema.parse(uid);
      // One batch: the ledger entry and the notification are written together or not at all; an
      // existing ledger entry fails the whole batch with ALREADY_EXISTS.
      const batch = fs.batch();
      batch.create(fs.doc(`jobLedger/${uid}-${n.id}`), { uid, id: n.id, sentAt: n.createdAt });
      batch.set(fs.doc(`users/${uid}/notifications/${n.id}`), n);
      try {
        await batch.commit();
      } catch (error) {
        if (alreadyExists(error)) return false;
        throw error;
      }
      return true;
    },
    async dayMinutes(streamId, from, to) {
      const snap = await db
        .ref(`minutes/${streamId}`)
        .orderByKey()
        .startAt(v2.minuteKey(from))
        .endAt(v2.minuteKey(to - 60_000))
        .get();
      const out: { ts: number; n: number }[] = [];
      snap.forEach((child) => {
        const n: unknown = child.child("n").val();
        if (typeof n === "number") out.push({ ts: Number(child.key), n });
      });
      return out;
    },
    async daySummary(streamId, day) {
      const snap = await fs.doc(`streams/${streamId}/days/${day}`).get();
      if (!snap.exists) return null;
      const s = v2.DaySummarySchema.safeParse(snap.data());
      return s.success ? s.data : null;
    },
    async mirrors() {
      const snap = await db.ref("streamStation").get();
      const out: { streamId: string; history: boolean }[] = [];
      snap.forEach((child) => {
        if (child.key !== null) {
          out.push({ streamId: child.key, history: child.child("history").val() === true });
        }
      });
      return out;
    },
    async addUsageReading(input) {
      const r = v2.UsageReadingSchema.parse(input);
      await fs.doc(`usageReadings/${r.id}`).create(r);
    },
    async deletedStations(cutoff) {
      const snap = await fs.collection("stations").where("deletedAt", "<=", cutoff).get();
      return snap.docs.map((d) => ({
        id: d.id,
        name: String(d.get("name")),
        deletedAt: Number(d.get("deletedAt")),
      }));
    },
    async purgeStation(stationId, cutoff) {
      const station = fs.doc(`stations/${stationId}`);
      const deletedAt: unknown = (await station.get()).get("deletedAt");
      if (typeof deletedAt !== "number" || deletedAt > cutoff) return false;
      const under = (name: string) => fs.collection(name).where("stationId", "==", stationId).get();
      for (const s of (await under("streams")).docs) {
        // `streamStation` and `stationAccess` stay, so nobody can claim the ids again.
        await db.ref().update(Object.fromEntries(SERIES.map((n) => [`${n}/${s.id}`, null])));
        await fs.recursiveDelete(s.ref);
      }
      for (const d of (await under("devices")).docs) await fs.recursiveDelete(d.ref);
      await fs.doc(`assemblies/${stationId}`).delete();
      await fs.doc(`ownershipOffers/${stationId}`).delete();
      await fs.doc(`publicStations/${stationId}`).delete();
      await db.ref(`stationAccess/${stationId}`).set({ ownerUid: v2.CUSTODY_UID, public: false });
      // Last, so an interrupted purge is found and finished by the next run.
      await fs.recursiveDelete(station);
      return true;
    },
  };
}

/** Reads one reduced metric from Cloud Monitoring with the jobs' own identity. */
export async function monitoringFetch(
  projectId: string,
  params: URLSearchParams,
): Promise<unknown> {
  const { access_token: token } = await applicationDefault().getAccessToken();
  const url = `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/timeSeries?${params.toString()}`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok)
    throw new Error(
      `Cloud Monitoring answered ${String(res.status)}: ${(await res.text()).slice(0, 300)}`,
    );
  return res.json();
}

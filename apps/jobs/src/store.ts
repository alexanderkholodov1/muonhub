/**
 * The jobs' access to MuonHub through the Admin SDK (spec 0105). It bypasses the security rules, so
 * every record it writes passes its zod schema here first, and it only ever creates: notifications
 * (each recorded first in the jobs' own ledger, `jobLedger/{id}`, so a notification its person
 * deleted is never sent again) and usage readings. The one exception is
 * `purgeStation`, which removes stations their owner deleted (spec 0106 FR6). The Admin SDK honours the emulator variables
 * (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_DATABASE_EMULATOR_HOST`), which the tests use.
 */
import { isDeepStrictEqual } from "node:util";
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
  deletedStations(cutoff: number): Promise<{ id: string; deletedAt: number }[]>;
  /** Pieces of complete recordings in the trash since `cutoff` or before (spec 0108 FR9). */
  trashedPieces(cutoff: number): Promise<{ path: string; bytes: number }[]>;
  purgePiece(path: string): Promise<void>;
  /** Recounts the space of every station and person from the pieces; returns what it corrected. */
  recountStorage(apply: boolean): Promise<string[]>;
  /** The owner of every station that is not deleted nor in custody. */
  stationOwners(): Promise<Map<string, string>>;
  /** Realtime Database access that differs from Firestore, by station; corrected with `apply`. */
  repairAccess(apply: boolean): Promise<string[]>;
  /** Realtime Database access of stations and streams that Firestore does not have. */
  orphanAccess(apply: boolean): Promise<string[]>;
  /** How many accounts are administrators in one database and not in the other. */
  adminMismatch(): Promise<number>;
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
        deletedAt: Number(d.get("deletedAt")),
      }));
    },
    async trashedPieces(cutoff) {
      const snap = await fs.collectionGroup("raw").where("trashedAt", "<=", cutoff).get();
      return snap.docs.map((d) => ({ path: d.ref.path, bytes: Number(d.get("bytes")) }));
    },
    async purgePiece(path) {
      await fs.recursiveDelete(fs.doc(path));
    },
    async stationOwners() {
      const snap = await fs.collection("stations").select("ownerUid", "deletedAt").get();
      return new Map(
        snap.docs
          .filter((d) => d.get("deletedAt") === undefined && d.get("ownerUid") !== v2.CUSTODY_UID)
          .map((d) => [d.id, String(d.get("ownerUid"))]),
      );
    },
    async repairAccess(apply) {
      const [stations, members, offers, current] = await Promise.all([
        fs.collection("stations").select("ownerUid", "deletedAt", "visibility").get(),
        fs.collectionGroup("members").select("uid", "role").get(),
        fs.collection("ownershipOffers").select("to").get(),
        db.ref("stationAccess").get(),
      ]);
      const offeredTo = new Map(offers.docs.map((d) => [d.id, String(d.get("to"))]));
      const wrong: string[] = [];
      for (const s of stations.docs) {
        const owner = String(s.get("ownerUid"));
        const deleted = s.get("deletedAt") !== undefined;
        // A deleted station is closed for everyone; its owner may only claim it back (spec 0106).
        const pending = deleted
          ? owner === v2.CUSTODY_UID
            ? undefined
            : owner
          : offeredTo.get(s.id);
        const role = (name: string): Record<string, true> | undefined => {
          const uids = members.docs
            .filter((m) => m.ref.parent.parent?.id === s.id && m.get("role") === name)
            .map((m) => String(m.get("uid")))
            .filter((uid) => uid !== owner);
          return deleted || uids.length === 0
            ? undefined
            : Object.fromEntries(uids.sort().map((uid) => [uid, true as const]));
        };
        const right: Record<string, unknown> = {
          ownerUid: deleted ? v2.CUSTODY_UID : owner,
          public: !deleted && s.get("visibility") === "public",
          pendingOwner: pending,
          editors: role("editor"),
          viewers: role("viewer"),
        };
        const now = current.child(s.id);
        const differ = Object.keys(right).filter(
          (k) => !isDeepStrictEqual(now.child(k).val() ?? undefined, right[k]),
        );
        if (differ.length === 0) continue;
        wrong.push(`station ${s.id}: ${differ.join(", ")}`);
        if (apply)
          await now.ref.update(Object.fromEntries(differ.map((k) => [k, right[k] ?? null])));
      }
      return wrong;
    },
    async orphanAccess(apply) {
      const [access, mirrors] = await Promise.all([
        db.ref("stationAccess").get(),
        db.ref("streamStation").get(),
      ]);
      const closed = new Set<string>();
      const orphans: { path: string; doc: string }[] = [];
      access.forEach((c) => {
        // A removed station keeps its entry, in custody, so nobody can claim its id again.
        if (c.child("ownerUid").val() === v2.CUSTODY_UID) closed.add(c.key!);
        else orphans.push({ path: `stationAccess/${c.key!}`, doc: `stations/${c.key!}` });
      });
      mirrors.forEach((c) => {
        if (!closed.has(String(c.child("stationId").val())))
          orphans.push({ path: `streamStation/${c.key!}`, doc: `streams/${c.key!}` });
      });
      const out: string[] = [];
      for (let i = 0; i < orphans.length; i += 100) {
        const part = orphans.slice(i, i + 100);
        const docs = await fs.getAll(...part.map((o) => fs.doc(o.doc)), { fieldMask: [] });
        for (const [k, o] of part.entries()) {
          if (docs[k]!.exists) continue;
          out.push(o.path);
          if (apply) await db.ref(o.path).remove();
        }
      }
      return out;
    },
    async adminMismatch() {
      const [docs, node] = await Promise.all([
        fs.collection("admins").get(),
        db.ref("admins").get(),
      ]);
      const a = new Set(docs.docs.map((d) => d.id));
      const b = new Set<string>();
      node.forEach((c) => void (c.val() === true && b.add(c.key!)));
      return [...a].filter((u) => !b.has(u)).length + [...b].filter((u) => !a.has(u)).length;
    },
    async recountStorage(apply) {
      // Metadata only: the contents live in their own documents (spec 0108).
      const [pieces, streams, stations, uses, stored] = await Promise.all([
        fs.collectionGroup("raw").select("bytes", "trashedAt", "streamId").get(),
        fs.collection("streams").select("stationId").get(),
        fs.collection("stations").select("ownerUid", "deletedAt").get(),
        fs.collection("storageUse").get(),
        fs.collection("stationStorage").get(),
      ]);
      const stationOf = new Map(streams.docs.map((d) => [d.id, String(d.get("stationId"))]));
      const payerOf = new Map(
        stations.docs.map((d) => [
          d.id,
          d.get("deletedAt") === undefined ? String(d.get("ownerUid")) : v2.CUSTODY_UID,
        ]),
      );
      const perStation = new Map<string, { bytes: number; trashBytes: number }>();
      let total = 0;
      for (const p of pieces.docs) {
        const sid = stationOf.get(String(p.get("streamId"))) ?? "";
        const s = perStation.get(sid) ?? { bytes: 0, trashBytes: 0 };
        const bytes = Number(p.get("bytes"));
        if (p.get("trashedAt") === undefined) s.bytes += bytes;
        else s.trashBytes += bytes;
        total += bytes;
        perStation.set(sid, s);
      }
      const perPerson = new Map<string, number>();
      const wrong: string[] = [];
      const updatedAt = Date.now();
      for (const d of stored.docs) {
        const s = perStation.get(d.id) ?? { bytes: 0, trashBytes: 0 };
        const payer = payerOf.get(d.id);
        if (payer === undefined) {
          wrong.push(`station ${d.id}: gone`);
          if (apply) await d.ref.delete();
          continue;
        }
        perPerson.set(payer, (perPerson.get(payer) ?? 0) + s.bytes);
        if (
          d.get("bytes") === s.bytes &&
          d.get("trashBytes") === s.trashBytes &&
          d.get("payer") === payer
        )
          continue;
        wrong.push(`station ${d.id}: ${String(d.get("bytes"))} -> ${String(s.bytes)} bytes`);
        if (apply) await d.ref.update({ ...s, payer, updatedAt });
      }
      for (const uid of new Set([...perPerson.keys(), ...uses.docs.map((d) => d.id)])) {
        const before: unknown = uses.docs.find((d) => d.id === uid)?.get("bytes") ?? 0;
        const bytes = perPerson.get(uid) ?? 0;
        if (before === bytes) continue;
        // No account id: these lines end in a public log.
        wrong.push(`one person: ${String(before)} -> ${String(bytes)} bytes`);
        if (apply)
          await fs.doc(`storageUse/${uid}`).set({ uid, bytes, updatedAt }, { merge: true });
      }
      const all = fs.doc("storageTotals/all");
      const before: unknown = (await all.get()).get("bytes") ?? 0;
      if (before !== total) {
        wrong.push(`total: ${String(before)} -> ${String(total)} bytes`);
        if (apply) await all.set({ bytes: total, updatedAt }, { merge: true });
      }
      return wrong;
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

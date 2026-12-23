/**
 * Operations (spec 0099): usage readings, admins, the audit log, announcements and account
 * deletion. One interface, a memory and a Firebase implementation; the Firestore rules are the
 * authority, the memory provider mirrors them.
 */
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  limit as fsLimit,
  orderBy,
  query,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QuerySnapshot,
  type QueryConstraint,
} from "firebase/firestore";
import { deleteUser, type Auth } from "firebase/auth";
import { get as rtGet, ref as rtRef, set as rtSet, type Database } from "firebase/database";
import { v2 } from "@muonhub/shared";
import { DataProviderError, mapError } from "./errors.js";
import { randomId } from "./public-station.js";
import { parseEntries, type ListResult, type Page } from "./quarantine.js";
import type { StationsApi } from "./interface.js";
import type { OwnershipApi } from "./ownership.js";
import { clearNotifications } from "./notifications.js";

/** What the owner chooses for a station when deleting their account (spec 0106 FR7). */
export type StationFate =
  { kind: "offer"; toUid: string } | { kind: "custody" } | { kind: "delete" };

export interface AuditQuery {
  /** At most 50 (default 50). */
  limit?: number;
  cursor?: string | null;
  action?: v2.AuditAction;
}

export interface OperationsApi {
  /** Admins only; create-only. */
  addUsageReading(reading: v2.UsageReading): Promise<void>;
  /** Readings with `takenAt >= sinceMs`, oldest first, at most 500. Admins only. */
  listUsageReadings(sinceMs: number): Promise<ListResult<v2.UsageReading>>;

  listAdmins(): Promise<ListResult<v2.AdminEntry>>;
  /** Writes `admins/{uid}` and its `adminChange` audit entry in one batch. */
  addAdmin(uid: string): Promise<void>;
  /**
   * Removes an admin with its audit entry in one batch. Refused (`conflict`) when it would leave
   * no admin: the rules cannot count, so the provider checks.
   */
  removeAdmin(uid: string): Promise<void>;
  /** Newest first. Admins only. */
  listAudit(q?: AuditQuery): Promise<Page<v2.AuditEntry>>;

  createAnnouncement(announcement: v2.Announcement): Promise<void>;
  /** Moves `endsAt` to now (or just after `startsAt` when it has not started). */
  endAnnouncement(id: string): Promise<void>;
  /** Announcements not yet ended (current and scheduled), soonest end first, at most 20. */
  listOpenAnnouncements(): Promise<ListResult<v2.Announcement>>;

  /**
   * What happens to each owned station when its owner deletes the account without choosing
   * (spec 0106 FR7): deleted when private and shared with nobody, left to MuonHub otherwise.
   */
  accountStations(): Promise<{ station: v2.Station; suggested: "custody" | "delete" }[]>;
  /**
   * Deletes the signed-in user's account (spec 0106 FR7), station by station, the sign-in last; a
   * failed attempt is resumed by calling it again. Fails with `conflict` for the last admin and
   * with `unauthenticated` when the sign-in is not recent (sign in again, then retry).
   */
  deleteMyAccount(fates?: Readonly<Record<string, StationFate>>): Promise<void>;
}

export const AUDIT_PAGE_MAX = 50;
export const ANNOUNCEMENTS_MAX = 20;
export const USAGE_READINGS_MAX = 500;
/** Firebase asks for a sign-in within about five minutes before deleting an account. */
export const RECENT_SIGN_IN_MS = 5 * 60_000;

export const newOperationsId = (): string => randomId();

function adminAudit(actorUid: string, targetUid: string, change: "added" | "removed", at: number) {
  return v2.AuditEntrySchema.parse({
    schemaVersion: 2,
    id: newOperationsId(),
    action: "adminChange",
    actorUid,
    targetId: targetUid,
    details: { change },
    createdAt: at,
  });
}

/** When it has not started, an announcement ends just after its start (the schema needs end > start). */
const endTime = (a: v2.Announcement, now: number): number => Math.max(now, a.startsAt + 1);

const auditLimit = (q?: AuditQuery): number =>
  Math.min(Math.max(1, Math.floor(q?.limit ?? AUDIT_PAGE_MAX)), AUDIT_PAGE_MAX);

type AccountStations = Pick<
  StationsApi & OwnershipApi,
  | "listMyStations"
  | "listSharedWithMe"
  | "leaveStation"
  | "listMembers"
  | "listDeletedStations"
  | "listOffersToMe"
  | "removeOwnershipOffer"
  | "getOwnershipOffer"
  | "offerOwnership"
  | "leaveToCustody"
  | "deleteStation"
>;

async function suggestedFates(
  stations: AccountStations,
): Promise<{ station: v2.Station; suggested: "custody" | "delete" }[]> {
  const owned = await stations.listMyStations();
  if (owned.quarantine.count > 0) {
    throw new DataProviderError("invalid-data", {
      message: "One of your stations cannot be read; ask MuonHub for help before deleting.",
    });
  }
  const out: { station: v2.Station; suggested: "custody" | "delete" }[] = [];
  for (const station of owned.items) {
    const alone =
      station.visibility === "private" &&
      (await stations.listMembers(station.id)).items.length === 0;
    out.push({ station, suggested: alone ? "delete" : "custody" });
  }
  return out;
}

/** The account-removal steps both providers share; each one can be repeated. */
async function deleteAccountSteps(
  steps: {
    /** Fails with `conflict` when the user is the only admin; true when they are an admin. */
    checkAdmin(): Promise<boolean>;
    dropAdmin(): Promise<void>;
    /** Every station the user is a member of, those deleted or unreadable included. */
    memberships(): Promise<string[]>;
    removeProfile(): Promise<void>;
    removeSignIn(): Promise<void>;
  },
  stations: AccountStations,
  fates: Readonly<Record<string, StationFate>>,
): Promise<void> {
  const admin = await steps.checkAdmin();
  for (const { station, suggested } of await suggestedFates(stations)) {
    const fate = fates[station.id] ?? { kind: suggested };
    if (fate.kind === "delete") await stations.deleteStation(station.id);
    else {
      if (fate.kind === "offer") {
        const pending = await stations.getOwnershipOffer(station.id);
        if (pending?.to !== fate.toUid) {
          if (pending !== null) await stations.removeOwnershipOffer(station.id);
          await stations.offerOwnership(station.id, fate.toUid);
        }
      }
      await stations.leaveToCustody(station.id);
    }
  }
  // Deleted stations go to custody too, so an admin can restore them after the account is gone.
  for (const s of (await stations.listDeletedStations()).items) await stations.leaveToCustody(s.id);
  for (const o of (await stations.listOffersToMe()).items)
    await stations.removeOwnershipOffer(o.stationId);
  for (const id of await steps.memberships()) await stations.leaveStation(id);
  if (admin) await steps.dropAdmin();
  await steps.removeProfile();
  await steps.removeSignIn();
}

const LAST_ADMIN = "Name another admin before deleting your account: MuonHub must keep one.";

// ── Memory ───────────────────────────────────────────────────────────────────────────────────

export interface MemoryOperationsHelpers {
  validate<T>(schema: { parse(v: unknown): T }, value: unknown, what: string): T;
  requireUid(): string;
  now(): number;
  getDocOrNull<T>(path: string, schema: { parse(v: unknown): T }): T | null;
  createDoc(path: string, value: unknown): void;
  updateDocFields(path: string, fields: object): void;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
  hasDoc(path: string): boolean;
  deleteDoc(path: string): void;
  stations(): AccountStations;
  /** Removes the signed-in account from the store and signs out. */
  removeSignIn(uid: string): void;
}

export function memoryOperations(h: MemoryOperationsHelpers): OperationsApi {
  const requireAdmin = (): string => {
    const uid = h.requireUid();
    if (!h.hasDoc(`admins/${uid}`)) throw new DataProviderError("permission-denied");
    return uid;
  };
  return {
    async addUsageReading(input) {
      const uid = requireAdmin();
      const r = h.validate(v2.UsageReadingSchema, input, "usage reading");
      if (r.recordedBy !== uid || r.takenAt > h.now() + 120_000)
        throw new DataProviderError("permission-denied");
      h.createDoc(`usageReadings/${r.id}`, r);
    },
    async listUsageReadings(sinceMs) {
      requireAdmin();
      const r = h.listDocs("usageReadings", v2.UsageReadingSchema);
      const items = r.items
        .filter((x) => x.takenAt >= sinceMs)
        .sort((a, b) => a.takenAt - b.takenAt)
        .slice(-USAGE_READINGS_MAX);
      return { ...r, items };
    },
    async listAdmins() {
      requireAdmin();
      return h.listDocs("admins", v2.AdminEntrySchema);
    },
    async addAdmin(uid) {
      const me = requireAdmin();
      const at = h.now();
      const entry = h.validate(v2.AdminEntrySchema, { uid, addedBy: me, addedAt: at }, "admin");
      h.createDoc(`admins/${uid}`, entry);
      const a = adminAudit(me, uid, "added", at);
      h.createDoc(`audit/${a.id}`, a);
    },
    async removeAdmin(uid) {
      const me = requireAdmin();
      if (!h.hasDoc(`admins/${uid}`)) throw new DataProviderError("not-found");
      if (h.listDocs("admins", v2.AdminEntrySchema).items.length <= 1)
        throw new DataProviderError("conflict", { message: "MuonHub must keep one admin." });
      h.deleteDoc(`admins/${uid}`);
      const a = adminAudit(me, uid, "removed", h.now());
      h.createDoc(`audit/${a.id}`, a);
    },
    async listAudit(q) {
      requireAdmin();
      const r = h.listDocs("audit", v2.AuditEntrySchema);
      const sorted = r.items
        .filter((a) => q?.action === undefined || a.action === q.action)
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
      const start =
        q?.cursor == null ? 0 : sorted.findIndex((a) => a.id === q.cursor) + 1 || sorted.length;
      const n = auditLimit(q);
      const items = sorted.slice(start, start + n);
      const last = items.at(-1);
      return {
        ...r,
        items,
        nextCursor: items.length === n && last !== undefined ? last.id : null,
      };
    },
    async createAnnouncement(input) {
      const uid = requireAdmin();
      const a = h.validate(v2.AnnouncementSchema, input, "announcement");
      if (a.createdBy !== uid) throw new DataProviderError("permission-denied");
      h.createDoc(`announcements/${a.id}`, a);
    },
    async endAnnouncement(id) {
      requireAdmin();
      const a = h.getDocOrNull(`announcements/${id}`, v2.AnnouncementSchema);
      if (a === null) throw new DataProviderError("not-found");
      const endsAt = endTime(a, h.now());
      if (endsAt >= a.endsAt) return; // already over
      h.updateDocFields(`announcements/${id}`, { endsAt });
    },
    async listOpenAnnouncements() {
      const now = h.now();
      const r = h.listDocs("announcements", v2.AnnouncementSchema);
      const items = r.items
        .filter((a) => a.endsAt > now)
        .sort((a, b) => a.endsAt - b.endsAt)
        .slice(0, ANNOUNCEMENTS_MAX);
      return { ...r, items };
    },
    accountStations: () => suggestedFates(h.stations()),
    async deleteMyAccount(fates = {}) {
      const uid = h.requireUid();
      await deleteAccountSteps(
        {
          async checkAdmin() {
            if (!h.hasDoc(`admins/${uid}`)) return false;
            if (h.listDocs("admins", v2.AdminEntrySchema).items.length <= 1)
              throw new DataProviderError("conflict", { message: LAST_ADMIN });
            return true;
          },
          async dropAdmin() {
            h.deleteDoc(`admins/${uid}`);
            const a = adminAudit(uid, uid, "removed", h.now());
            h.createDoc(`audit/${a.id}`, a);
          },
          async memberships() {
            return (await h.stations().listSharedWithMe()).items.map((s) => s.station.id);
          },
          async removeProfile() {
            for (const n of h.listDocs(`users/${uid}/notifications`, v2.NotificationSchema).items) {
              h.deleteDoc(`users/${uid}/notifications/${n.id}`);
            }
            const user = h.getDocOrNull(`users/${uid}`, v2.UserSchema);
            if (user !== null) h.deleteDoc(`usernames/${user.username}`);
            h.deleteDoc(`publicProfiles/${uid}`);
            h.deleteDoc(`storageUse/${uid}`);
            h.deleteDoc(`ownStorage/${uid}`);
            h.deleteDoc(`users/${uid}`);
          },
          async removeSignIn() {
            h.removeSignIn(uid);
          },
        },
        h.stations(),
        fates,
      );
    },
  };
}

// ── Firebase ─────────────────────────────────────────────────────────────────────────────────

export interface FirebaseOperationsHelpers {
  readonly fs: Firestore;
  readonly rt: Database;
  readonly auth: Auth;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  parse<T>(schema: { parse(value: unknown): T }, value: unknown, what: string): T;
  requireUid(): string;
  now(): number;
  createStrict(writes: readonly [ref: DocumentReference, data: object][]): Promise<void>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
  serverDoc(ref: DocumentReference): Promise<DocumentSnapshot>;
  serverDocs(q: Query): Promise<QuerySnapshot>;
  stations(): AccountStations;
}

export function firebaseOperations(h: FirebaseOperationsHelpers): OperationsApi {
  const { fs, guard } = h;
  // The Realtime Database rules cannot read Firestore, so the admins are mirrored there (spec 0106
  // FR4). The mirror goes first: it fails before anything changed when it is missing.
  const mirrorAdmin = (uid: string, on: boolean): Promise<void> =>
    rtSet(rtRef(h.rt, `admins/${uid}`), on ? true : null);
  const removeAdminEntry = async (uid: string, by: string): Promise<void> => {
    try {
      await mirrorAdmin(uid, false);
    } catch (error) {
      // Removing oneself, a repeat after an interruption is refused: the right is already gone.
      if (mapError(error).code !== "permission-denied") throw error;
      if ((await rtGet(rtRef(h.rt, `admins/${uid}`))).exists()) throw error;
    }
    const a = adminAudit(by, uid, "removed", h.now());
    const batch = writeBatch(fs);
    batch.delete(doc(fs, "admins", uid));
    batch.set(doc(fs, "audit", a.id), a);
    await batch.commit();
  };
  return {
    addUsageReading: (input) =>
      guard(async () => {
        const r = h.parse(v2.UsageReadingSchema, input, "usage reading");
        await h.createStrict([[doc(fs, "usageReadings", r.id), r]]);
      }),
    listUsageReadings: (sinceMs) =>
      guard(async () => {
        const r = await h.listParsed(
          query(
            collection(fs, "usageReadings"),
            where("takenAt", ">=", sinceMs),
            orderBy("takenAt", "desc"),
            fsLimit(USAGE_READINGS_MAX),
          ),
          v2.UsageReadingSchema,
        );
        return { ...r, items: r.items.sort((a, b) => a.takenAt - b.takenAt) };
      }),
    listAdmins: () => guard(() => h.listParsed(collection(fs, "admins"), v2.AdminEntrySchema)),
    addAdmin: (uid) =>
      guard(async () => {
        const me = h.requireUid();
        const at = h.now();
        const entry = h.parse(v2.AdminEntrySchema, { uid, addedBy: me, addedAt: at }, "admin");
        const a = adminAudit(me, uid, "added", at);
        await mirrorAdmin(uid, true);
        const batch = writeBatch(fs);
        batch.set(doc(fs, "admins", uid), entry);
        batch.set(doc(fs, "audit", a.id), a);
        try {
          await batch.commit();
        } catch (error) {
          // Not recorded as an admin: they must not keep the right in the other database.
          if (!(await h.serverDoc(doc(fs, "admins", uid))).exists()) await mirrorAdmin(uid, false);
          throw error;
        }
      }),
    removeAdmin: (uid) =>
      guard(async () => {
        const me = h.requireUid();
        const admins = await h.serverDocs(query(collection(fs, "admins"), fsLimit(2)));
        if (admins.size <= 1)
          throw new DataProviderError("conflict", { message: "MuonHub must keep one admin." });
        if (!(await h.serverDoc(doc(fs, "admins", uid))).exists())
          throw new DataProviderError("not-found");
        await removeAdminEntry(uid, me);
      }),
    listAudit: (q) =>
      guard(async () => {
        const n = auditLimit(q);
        const parts: QueryConstraint[] = [
          ...(q?.action === undefined ? [] : [where("action", "==", q.action)]),
          orderBy("createdAt", "desc"),
        ];
        if (q?.cursor != null) {
          const after = await h.serverDoc(doc(fs, "audit", q.cursor));
          if (!after.exists()) throw new DataProviderError("invalid-argument");
          parts.push(startAfter(after));
        }
        const snap = await h.serverDocs(query(collection(fs, "audit"), ...parts, fsLimit(n)));
        const r = parseEntries(
          snap.docs.map((d) => [d.id, d.data()] as const),
          (_key, value) => v2.AuditEntrySchema.parse(value),
        );
        const last = snap.docs.at(-1);
        return { ...r, nextCursor: snap.size === n && last !== undefined ? last.id : null };
      }),
    createAnnouncement: (input) =>
      guard(async () => {
        const a = h.parse(v2.AnnouncementSchema, input, "announcement");
        await h.createStrict([[doc(fs, "announcements", a.id), a]]);
      }),
    endAnnouncement: (id) =>
      guard(async () => {
        const snap = await h.serverDoc(doc(fs, "announcements", id));
        if (!snap.exists()) throw new DataProviderError("not-found");
        const a = h.parse(v2.AnnouncementSchema, snap.data(), "announcement");
        const endsAt = endTime(a, h.now());
        if (endsAt >= a.endsAt) return;
        await updateDoc(doc(fs, "announcements", id), { endsAt });
      }),
    listOpenAnnouncements: () =>
      guard(() =>
        h.listParsed(
          query(
            collection(fs, "announcements"),
            where("endsAt", ">", h.now()),
            orderBy("endsAt", "asc"),
            fsLimit(ANNOUNCEMENTS_MAX),
          ),
          v2.AnnouncementSchema,
        ),
      ),
    accountStations: () => guard(() => suggestedFates(h.stations())),
    // Each step has its own deadline; the whole removal may take many of them.
    deleteMyAccount: async (fates = {}) => {
      const uid = h.requireUid();
      const current = h.auth.currentUser;
      if (current === null) throw new DataProviderError("unauthenticated");
      // Checked first, so nothing is removed when Firebase would refuse the last step.
      const authTime = Date.parse((await guard(() => current.getIdTokenResult())).authTime);
      if (!(h.now() - authTime <= RECENT_SIGN_IN_MS)) {
        throw new DataProviderError("unauthenticated", {
          message: "Sign in again to confirm, then delete the account.",
        });
      }
      await deleteAccountSteps(
        {
          checkAdmin: () =>
            guard(async () => {
              if (!(await h.serverDoc(doc(fs, "admins", uid))).exists()) return false;
              const admins = await h.serverDocs(query(collection(fs, "admins"), fsLimit(2)));
              if (admins.size <= 1)
                throw new DataProviderError("conflict", { message: LAST_ADMIN });
              return true;
            }),
          dropAdmin: () => guard(() => removeAdminEntry(uid, uid)),
          memberships: () =>
            guard(async () => {
              const mine = await h.serverDocs(
                query(collectionGroup(fs, "members"), where("uid", "==", uid)),
              );
              return mine.docs.flatMap((d) => d.ref.parent.parent?.id ?? []);
            }),
          removeProfile: () =>
            guard(async () => {
              await clearNotifications(fs, uid);
              const userSnap = await h.serverDoc(doc(fs, "users", uid));
              const batch = writeBatch(fs);
              if (userSnap.exists()) {
                const user = h.parse(v2.UserSchema, userSnap.data(), "user");
                batch.delete(doc(fs, "usernames", user.username));
                // Absent when an earlier attempt got this far; the rules refuse deleting nothing.
                batch.delete(doc(fs, "users", uid));
              }
              batch.delete(doc(fs, "publicProfiles", uid));
              batch.delete(doc(fs, "ownStorage", uid));
              // The space counter goes too, unless a station still charged to it could not be
              // settled; the purge job corrects that one (spec 0108 FR9).
              await deleteDoc(doc(fs, "storageUse", uid)).catch((error: unknown) => {
                if (mapError(error).code !== "permission-denied") throw error;
              });
              await batch.commit();
            }),
          removeSignIn: () => guard(() => deleteUser(current)),
        },
        h.stations(),
        fates,
      );
    },
  };
}

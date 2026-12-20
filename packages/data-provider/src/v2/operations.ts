/**
 * Operations (spec 0099): usage readings, admins, the audit log, announcements and account
 * deletion. One interface, a memory and a Firebase implementation; the Firestore rules are the
 * authority, the memory provider mirrors them.
 */
import {
  collection,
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
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import { randomId } from "./public-station.js";
import { parseEntries, type ListResult, type Page } from "./quarantine.js";
import type { StationsApi } from "./interface.js";
import { clearNotifications } from "./notifications.js";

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
   * Deletes the signed-in user's account (FR10). Refused with `conflict` while they own a station
   * or are an admin (another admin removes the role first, which keeps one admin);
   * with `unauthenticated` when the sign-in is not recent (sign in again, then retry). Leaves every
   * shared station, deletes the user document, username claim and public profile in one batch, then
   * the sign-in account.
   */
  deleteMyAccount(): Promise<void>;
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

/** The account-removal steps both providers share. */
async function deleteAccountSteps(
  isAdmin: () => Promise<boolean>,
  stations: Pick<StationsApi, "listMyStations" | "listSharedWithMe" | "leaveStation">,
  removeProfile: () => Promise<void>,
  removeSignIn: () => Promise<void>,
): Promise<void> {
  if (await isAdmin()) {
    throw new DataProviderError("conflict", {
      message: "Ask another admin to remove your admin role before deleting your account.",
    });
  }
  const owned = await stations.listMyStations();
  if (owned.items.length > 0 || owned.quarantine.count > 0) {
    throw new DataProviderError("conflict", {
      message: "Transfer or delete the stations you own before deleting your account.",
    });
  }
  const shared = await stations.listSharedWithMe();
  for (const { station } of shared.items) await stations.leaveStation(station.id);
  await removeProfile();
  await removeSignIn();
}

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
  stations(): Pick<StationsApi, "listMyStations" | "listSharedWithMe" | "leaveStation">;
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
    async deleteMyAccount() {
      const uid = h.requireUid();
      await deleteAccountSteps(
        async () => h.hasDoc(`admins/${uid}`),
        h.stations(),
        async () => {
          for (const n of h.listDocs(`users/${uid}/notifications`, v2.NotificationSchema).items) {
            h.deleteDoc(`users/${uid}/notifications/${n.id}`);
          }
          const user = h.getDocOrNull(`users/${uid}`, v2.UserSchema);
          if (user !== null) h.deleteDoc(`usernames/${user.username}`);
          h.deleteDoc(`publicProfiles/${uid}`);
          h.deleteDoc(`users/${uid}`);
        },
        async () => h.removeSignIn(uid),
      );
    },
  };
}

// ── Firebase ─────────────────────────────────────────────────────────────────────────────────

export interface FirebaseOperationsHelpers {
  readonly fs: Firestore;
  readonly auth: Auth;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  parse<T>(schema: { parse(value: unknown): T }, value: unknown, what: string): T;
  requireUid(): string;
  now(): number;
  createStrict(writes: readonly [ref: DocumentReference, data: object][]): Promise<void>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
  serverDoc(ref: DocumentReference): Promise<DocumentSnapshot>;
  serverDocs(q: Query): Promise<QuerySnapshot>;
  stations(): Pick<StationsApi, "listMyStations" | "listSharedWithMe" | "leaveStation">;
}

export function firebaseOperations(h: FirebaseOperationsHelpers): OperationsApi {
  const { fs, guard } = h;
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
        const batch = writeBatch(fs);
        batch.set(doc(fs, "admins", uid), entry);
        batch.set(doc(fs, "audit", a.id), a);
        await batch.commit();
      }),
    removeAdmin: (uid) =>
      guard(async () => {
        const me = h.requireUid();
        const admins = await h.serverDocs(query(collection(fs, "admins"), fsLimit(2)));
        if (admins.size <= 1)
          throw new DataProviderError("conflict", { message: "MuonHub must keep one admin." });
        if (!(await h.serverDoc(doc(fs, "admins", uid))).exists())
          throw new DataProviderError("not-found");
        const a = adminAudit(me, uid, "removed", h.now());
        const batch = writeBatch(fs);
        batch.delete(doc(fs, "admins", uid));
        batch.set(doc(fs, "audit", a.id), a);
        await batch.commit();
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
    deleteMyAccount: () =>
      guard(async () => {
        const uid = h.requireUid();
        const current = h.auth.currentUser;
        if (current === null) throw new DataProviderError("unauthenticated");
        // Checked first, so nothing is removed when Firebase would refuse the last step.
        const authTime = Date.parse((await current.getIdTokenResult()).authTime);
        if (!(h.now() - authTime <= RECENT_SIGN_IN_MS)) {
          throw new DataProviderError("unauthenticated", {
            message: "Sign in again to confirm, then delete the account.",
          });
        }
        await deleteAccountSteps(
          async () => (await h.serverDoc(doc(fs, "admins", uid))).exists(),
          h.stations(),
          async () => {
            await clearNotifications(fs, uid);
            const userSnap = await h.serverDoc(doc(fs, "users", uid));
            const batch = writeBatch(fs);
            if (userSnap.exists()) {
              const user = h.parse(v2.UserSchema, userSnap.data(), "user");
              batch.delete(doc(fs, "usernames", user.username));
            }
            batch.delete(doc(fs, "publicProfiles", uid));
            batch.delete(doc(fs, "users", uid));
            await batch.commit();
          },
          () => deleteUser(current),
        );
      }),
  };
}

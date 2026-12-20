/**
 * The signed-in person's notifications (spec 0105 FR1, FR2). The jobs create them (Admin SDK); a
 * client only lists, marks read once and deletes its own. Memory and Firebase implementations.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit as fsLimit,
  orderBy,
  query,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import type { ListResult } from "./quarantine.js";

export interface NotificationsApi {
  /** Newest first, at most 50. */
  listMyNotifications(): Promise<ListResult<v2.Notification>>;
  /** Sets `readAt` once; already read is a no-op. */
  markNotificationRead(id: string): Promise<void>;
  deleteNotification(id: string): Promise<void>;
}

const newestFirst = (a: v2.Notification, b: v2.Notification): number => b.createdAt - a.createdAt;

function checkId(id: string): void {
  if (!v2.IdSchema.safeParse(id).success) {
    throw new DataProviderError("invalid-argument", { message: "Invalid notification id." });
  }
}

export interface MemoryNotificationsHelpers {
  requireUid(): string;
  now(): number;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
  getDocOrNull<T>(path: string, schema: { parse(v: unknown): T }): T | null;
  updateDocFields(path: string, fields: object): void;
  deleteDoc(path: string): void;
}

export function memoryNotifications(h: MemoryNotificationsHelpers): NotificationsApi {
  const path = (id: string): string => `users/${h.requireUid()}/notifications/${id}`;
  return {
    async listMyNotifications() {
      const r = h.listDocs(`users/${h.requireUid()}/notifications`, v2.NotificationSchema);
      return { ...r, items: [...r.items].sort(newestFirst).slice(0, v2.NOTIFICATION_LIST_MAX) };
    },
    async markNotificationRead(id) {
      checkId(id);
      const current = h.getDocOrNull(path(id), v2.NotificationSchema);
      if (current === null) throw new DataProviderError("not-found");
      if (current.readAt === undefined) h.updateDocFields(path(id), { readAt: h.now() });
    },
    async deleteNotification(id) {
      checkId(id);
      h.deleteDoc(path(id));
    },
  };
}

export interface FirebaseNotificationsHelpers {
  readonly fs: Firestore;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  requireUid(): string;
  now(): number;
  listParsed<T>(
    q: ReturnType<typeof query>,
    schema: { parse(value: unknown): T },
  ): Promise<ListResult<T>>;
}

export function firebaseNotifications(h: FirebaseNotificationsHelpers): NotificationsApi {
  const { fs, guard } = h;
  const mine = () => collection(fs, "users", h.requireUid(), "notifications");
  return {
    listMyNotifications: () =>
      guard(() =>
        h.listParsed(
          query(mine(), orderBy("createdAt", "desc"), fsLimit(v2.NOTIFICATION_LIST_MAX)),
          v2.NotificationSchema,
        ),
      ),
    markNotificationRead: (id) =>
      guard(async () => {
        checkId(id);
        const ref = doc(mine(), id);
        const snap = await getDoc(ref);
        if (!snap.exists()) throw new DataProviderError("not-found");
        // Marked once: the rules refuse a second `readAt`.
        if (v2.NotificationSchema.parse(snap.data()).readAt !== undefined) return;
        await updateDoc(ref, { readAt: h.now() });
      }),
    deleteNotification: (id) =>
      guard(async () => {
        checkId(id);
        await deleteDoc(doc(mine(), id));
      }),
  };
}

/** Deletes every notification of `uid` (account deletion, spec 0105 FR1). */
export async function clearNotifications(fs: Firestore, uid: string): Promise<void> {
  const col = collection(fs, "users", uid, "notifications");
  for (;;) {
    const page = await getDocs(query(col, fsLimit(v2.NOTIFICATION_LIST_MAX)));
    if (page.empty) return;
    await Promise.all(page.docs.map((d) => deleteDoc(d.ref)));
  }
}

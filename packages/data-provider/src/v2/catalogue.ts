/**
 * Device-type catalogue (spec 0098 FR5–FR8): status changes with their audit entry, admin labels,
 * feedback threads, and whether the signed-in user is an admin. One interface, a memory and a
 * Firebase implementation; the Firestore rules are the authority, the memory provider mirrors them
 * with the same transition table (`@muonhub/byod`).
 */
import {
  collection,
  doc,
  getDoc,
  limit,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  type DocumentReference,
  type Firestore,
  type Query,
} from "firebase/firestore";
import { allowedTransitions, type CatalogueActor } from "@muonhub/byod";
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import { randomId } from "./public-station.js";
import type { ListResult } from "./quarantine.js";

export interface CatalogueApi {
  /** True when `admins/{uid}` exists for the signed-in user. */
  amIAdmin(): Promise<boolean>;
  /**
   * Moves the version of a device type that the caller has read to `status`, with a
   * `deviceTypeStatusChange` audit entry in the same write. `conflict` when its author changed it
   * meanwhile (nobody verifies what they have not seen); `permission-denied` when the caller may
   * not make that move.
   */
  setDeviceTypeStatus(typeId: string, version: number, status: v2.DeviceTypeStatus): Promise<void>;
  /** Admins only. An empty list removes every label. */
  setDeviceTypeLabels(typeId: string, labels: readonly v2.DeviceTypeLabel[]): Promise<void>;
  addDeviceTypeFeedback(feedback: v2.DeviceTypeFeedback): Promise<void>;
  /** The newest `LIST_LIMIT`, oldest first. */
  listDeviceTypeFeedback(typeId: string): Promise<ListResult<v2.DeviceTypeFeedback>>;
  /** The type's author or an admin. */
  resolveDeviceTypeFeedback(typeId: string, feedbackId: string): Promise<void>;
}

/** The most entries one list reads; the rules admit no more. */
export const LIST_LIMIT = 100;

/** A new random id for a feedback message or an audit entry. */
export const newCatalogueId = (): string => randomId();

const byCreated = (a: v2.DeviceTypeFeedback, b: v2.DeviceTypeFeedback): number =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

function auditEntry(actorUid: string, typeId: string, status: string, at: number): v2.AuditEntry {
  return v2.AuditEntrySchema.parse({
    schemaVersion: 2,
    id: newCatalogueId(),
    action: "deviceTypeStatusChange",
    actorUid,
    targetId: typeId,
    details: { status },
    createdAt: at,
  });
}

// ── Memory ───────────────────────────────────────────────────────────────────────────────────

export interface MemoryCatalogueHelpers {
  validate<T>(schema: { parse(v: unknown): T }, value: unknown, what: string): T;
  requireUid(): string;
  now(): number;
  getDocOrNull<T>(path: string, schema: { parse(v: unknown): T }): T | null;
  createDoc(path: string, value: unknown): void;
  updateDocFields(path: string, fields: object): void;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
  hasDoc(path: string): boolean;
}

export function memoryCatalogue(h: MemoryCatalogueHelpers): CatalogueApi {
  const isAdmin = (uid: string): boolean => h.hasDoc(`admins/${uid}`);
  const typeOrThrow = (typeId: string): v2.DeviceType => {
    const t = h.getDocOrNull(`deviceTypes/${typeId}`, v2.DeviceTypeSchema);
    if (t === null) throw new DataProviderError("not-found");
    return t;
  };
  const actorOf = (t: v2.DeviceType, uid: string): CatalogueActor =>
    isAdmin(uid) ? "admin" : t.authorUid === uid ? "author" : "other";
  const readable = (t: v2.DeviceType, uid: string): boolean =>
    t.status !== "draft" || actorOf(t, uid) !== "other";
  return {
    async amIAdmin() {
      return isAdmin(h.requireUid());
    },
    async setDeviceTypeStatus(typeId, version, status) {
      const uid = h.requireUid();
      const t = typeOrThrow(typeId);
      if (t.version !== version) throw new DataProviderError("conflict");
      if (!allowedTransitions(t.status, actorOf(t, uid)).includes(status))
        throw new DataProviderError("permission-denied");
      h.updateDocFields(`deviceTypes/${typeId}`, { status });
      const a = auditEntry(uid, typeId, status, h.now());
      h.createDoc(`audit/${a.id}`, a);
    },
    async setDeviceTypeLabels(typeId, labels) {
      const uid = h.requireUid();
      typeOrThrow(typeId);
      if (!isAdmin(uid)) throw new DataProviderError("permission-denied");
      const valid = h.validate(v2.DeviceTypeLabelSchema.array().max(2), [...labels], "labels");
      h.updateDocFields(`deviceTypes/${typeId}`, { labels: [...new Set(valid)] });
    },
    async addDeviceTypeFeedback(input) {
      const uid = h.requireUid();
      const f = h.validate(v2.DeviceTypeFeedbackSchema, input, "feedback");
      if (f.authorUid !== uid || f.resolved) throw new DataProviderError("permission-denied");
      if (!readable(typeOrThrow(f.typeId), uid)) throw new DataProviderError("permission-denied");
      h.createDoc(`deviceTypes/${f.typeId}/feedback/${f.id}`, f);
    },
    async listDeviceTypeFeedback(typeId) {
      const uid = h.requireUid();
      if (!readable(typeOrThrow(typeId), uid)) throw new DataProviderError("permission-denied");
      const r = h.listDocs(`deviceTypes/${typeId}/feedback`, v2.DeviceTypeFeedbackSchema);
      const items = r.items.sort(byCreated);
      return { ...r, items: items.slice(-LIST_LIMIT), truncated: items.length > LIST_LIMIT };
    },
    async resolveDeviceTypeFeedback(typeId, feedbackId) {
      const uid = h.requireUid();
      const t = typeOrThrow(typeId);
      if (actorOf(t, uid) === "other") throw new DataProviderError("permission-denied");
      const path = `deviceTypes/${typeId}/feedback/${feedbackId}`;
      if (h.getDocOrNull(path, v2.DeviceTypeFeedbackSchema) === null)
        throw new DataProviderError("not-found");
      h.updateDocFields(path, { resolved: true });
    },
  };
}

// ── Firebase ─────────────────────────────────────────────────────────────────────────────────

export interface FirebaseCatalogueHelpers {
  readonly fs: Firestore;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  parse<T>(schema: { parse(value: unknown): T }, value: unknown, what: string): T;
  requireUid(): string;
  now(): number;
  createStrict(writes: readonly [ref: DocumentReference, data: object][]): Promise<void>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
}

export function firebaseCatalogue(h: FirebaseCatalogueHelpers): CatalogueApi {
  const { fs, guard } = h;
  return {
    amIAdmin: () => guard(async () => (await getDoc(doc(fs, "admins", h.requireUid()))).exists()),
    setDeviceTypeStatus: (typeId, version, status) =>
      guard(async () => {
        const s = h.parse(v2.DeviceTypeStatusSchema, status, "status");
        const a = auditEntry(h.requireUid(), typeId, s, h.now());
        const ref = doc(fs, "deviceTypes", typeId);
        await runTransaction(fs, async (tx) => {
          const now = await tx.get(ref);
          if (!now.exists()) throw new DataProviderError("not-found");
          if (now.get("version") !== version) throw new DataProviderError("conflict");
          tx.update(ref, { status: s });
          tx.set(doc(fs, "audit", a.id), a);
        });
      }),
    setDeviceTypeLabels: (typeId, labels) =>
      guard(async () => {
        const valid = h.parse(v2.DeviceTypeLabelSchema.array().max(2), [...labels], "labels");
        await updateDoc(doc(fs, "deviceTypes", typeId), { labels: [...new Set(valid)] });
      }),
    addDeviceTypeFeedback: (input) =>
      guard(async () => {
        const f = h.parse(v2.DeviceTypeFeedbackSchema, input, "feedback");
        await h.createStrict([[doc(fs, "deviceTypes", f.typeId, "feedback", f.id), f]]);
      }),
    listDeviceTypeFeedback: (typeId) =>
      guard(async () => {
        const r = await h.listParsed(
          query(
            collection(fs, "deviceTypes", typeId, "feedback"),
            orderBy("createdAt", "desc"),
            limit(LIST_LIMIT),
          ),
          v2.DeviceTypeFeedbackSchema,
        );
        return {
          ...r,
          items: r.items.sort(byCreated),
          truncated: r.items.length + r.quarantine.count >= LIST_LIMIT,
        };
      }),
    resolveDeviceTypeFeedback: (typeId, feedbackId) =>
      guard(async () => {
        await updateDoc(doc(fs, "deviceTypes", typeId, "feedback", feedbackId), {
          resolved: true,
        });
      }),
  };
}

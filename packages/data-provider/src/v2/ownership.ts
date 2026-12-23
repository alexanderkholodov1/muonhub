/**
 * Station ownership (spec 0106): offers with acceptance, custody, deletion with undo. One
 * interface, a memory and a Firebase implementation; the security rules are the authority and the
 * memory provider mirrors them.
 *
 * Order across the two databases: a step that takes rights away writes the access mirror first; a
 * step that gives them writes Firestore first. Every step after the first can be repeated.
 */
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  query,
  runTransaction,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Query,
} from "firebase/firestore";
import { get as rtGet, ref as rtRef, update as rtUpdate, type Database } from "firebase/database";
import { v2 } from "@muonhub/shared";
import { DataProviderError, mapError, parseInput, parseStored } from "./errors.js";
import type { StationsApi } from "./interface.js";
import { isPublic, newTransferId } from "./public-station.js";
import type { StorageApi } from "./storage.js";
import type { ListResult } from "./quarantine.js";

/** How long a deleted station can be restored before the purge job may remove it (FR5, FR6). */
export const RESTORE_WINDOW_MS = v2.RESTORE_WINDOW_MS;

export interface OwnershipApi {
  /**
   * The owner offers a station to one person. Nothing changes until they accept. Repeating it for the
   * same person is harmless; `conflict` while it is offered to someone else.
   */
  offerOwnership(stationId: string, toUid: string): Promise<void>;
  /** The offer pending on a station the user owns, or null. */
  getOwnershipOffer(stationId: string): Promise<v2.OwnershipOffer | null>;
  /** Offers waiting for the signed-in user. */
  listOffersToMe(): Promise<ListResult<v2.OwnershipOffer>>;
  /** The owner takes the offer back, or the recipient declines it. */
  removeOwnershipOffer(stationId: string): Promise<void>;
  /** The recipient accepts: they own the station when this resolves. Can be repeated. */
  acceptOwnership(stationId: string): Promise<void>;
  /** The owner leaves the station to MuonHub; a pending offer stays open. */
  leaveToCustody(stationId: string): Promise<void>;
  /** Stations in custody, deleted ones included. Admins only. */
  listCustodyStations(): Promise<ListResult<v2.Station>>;

  /** Deletes a station; it can be restored for {@link RESTORE_WINDOW_MS}. */
  deleteStation(stationId: string): Promise<void>;
  /** Undoes a deletion. The station comes back private. Can be repeated. */
  restoreStation(stationId: string): Promise<void>;
  /** Deleted stations of the signed-in user that can still be restored. */
  listDeletedStations(): Promise<ListResult<v2.Station>>;
}

const own = (s: v2.Station, uid: string, admin: boolean): boolean =>
  s.ownerUid === uid || (s.ownerUid === v2.CUSTODY_UID && admin);

const filtered = <T>(r: ListResult<T>, keep: (item: T) => boolean): ListResult<T> => ({
  ...r,
  items: r.items.filter(keep),
});

// ── Memory ───────────────────────────────────────────────────────────────────────────────────

export interface MemoryOwnershipHelpers {
  stations(): Pick<StorageApi, "settleStationStorage">;
  requireUid(): string;
  now(): number;
  getDocOrNull<T>(path: string, schema: { parse(v: unknown): T }): T | null;
  createDoc(path: string, value: unknown): void;
  putDoc(path: string, value: unknown): void;
  updateDocFields(path: string, fields: object): void;
  deleteDoc(path: string): void;
  hasDoc(path: string): boolean;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
}

export function memoryOwnership(h: MemoryOwnershipHelpers): OwnershipApi {
  const isAdmin = (): boolean => h.hasDoc(`admins/${h.requireUid()}`);
  const station = (id: string): v2.Station => {
    const s = h.getDocOrNull(`stations/${id}`, v2.StationSchema);
    if (s === null) throw new DataProviderError("not-found");
    return s;
  };
  const mine = (id: string): v2.Station => {
    const s = station(id);
    if (!own(s, h.requireUid(), isAdmin())) throw new DataProviderError("permission-denied");
    return s;
  };
  const move = (s: v2.Station, to: string): void => {
    const id = newTransferId();
    const at = h.now();
    h.createDoc(`ownershipTransfers/${id}`, {
      schemaVersion: 2,
      id,
      stationId: s.id,
      from: s.ownerUid,
      to,
      createdAt: at,
    });
    h.updateDocFields(`stations/${s.id}`, { ownerUid: to, transferId: id, updatedAt: at });
  };
  return {
    async offerOwnership(stationId, toUid) {
      const s = mine(stationId);
      if (s.deletedAt !== undefined) throw new DataProviderError("permission-denied");
      if (toUid === s.ownerUid) throw new DataProviderError("invalid-argument");
      parseInput(v2.UidSchema, toUid);
      const pending = h.getDocOrNull(`ownershipOffers/${stationId}`, v2.OwnershipOfferSchema);
      if (pending !== null) {
        if (pending.to !== toUid) throw new DataProviderError("conflict");
        return;
      }
      if (!h.hasDoc(`users/${toUid}`)) throw new DataProviderError("permission-denied");
      h.createDoc(`ownershipOffers/${stationId}`, {
        schemaVersion: 2,
        stationId,
        stationName: s.name,
        from: s.ownerUid,
        to: toUid,
        createdAt: h.now(),
      });
    },
    async getOwnershipOffer(stationId) {
      return h.getDocOrNull(`ownershipOffers/${stationId}`, v2.OwnershipOfferSchema);
    },
    async listOffersToMe() {
      const uid = h.requireUid();
      return filtered(h.listDocs("ownershipOffers", v2.OwnershipOfferSchema), (o) => o.to === uid);
    },
    async removeOwnershipOffer(stationId) {
      const uid = h.requireUid();
      const o = h.getDocOrNull(`ownershipOffers/${stationId}`, v2.OwnershipOfferSchema);
      if (o === null) return;
      if (o.from !== uid && o.to !== uid && !isAdmin())
        throw new DataProviderError("permission-denied");
      h.deleteDoc(`ownershipOffers/${stationId}`);
    },
    async acceptOwnership(stationId) {
      const uid = h.requireUid();
      const s = station(stationId);
      if (s.ownerUid === uid) return;
      const o = h.getDocOrNull(`ownershipOffers/${stationId}`, v2.OwnershipOfferSchema);
      if (
        o === null ||
        o.to !== uid ||
        s.deletedAt !== undefined ||
        (o.from !== s.ownerUid && s.ownerUid !== v2.CUSTODY_UID)
      )
        throw new DataProviderError("permission-denied");
      move(s, uid);
      h.deleteDoc(`ownershipOffers/${stationId}`);
      h.deleteDoc(`stations/${stationId}/members/${uid}`);
      for (const d of h.listDocs("devices", v2.DeviceSchema).items)
        if (d.stationId === stationId) h.updateDocFields(`devices/${d.id}`, { ownerUid: uid });
      await h.stations().settleStationStorage(stationId);
    },
    async leaveToCustody(stationId) {
      const s = station(stationId);
      if (s.ownerUid !== h.requireUid()) throw new DataProviderError("permission-denied");
      move(s, v2.CUSTODY_UID);
      await h.stations().settleStationStorage(stationId);
    },
    async listCustodyStations() {
      if (!isAdmin()) throw new DataProviderError("permission-denied");
      return filtered(
        h.listDocs("stations", v2.StationSchema),
        (s) => s.ownerUid === v2.CUSTODY_UID,
      );
    },
    async deleteStation(stationId) {
      const s = mine(stationId);
      if (s.deletedAt !== undefined) return;
      const at = h.now();
      h.deleteDoc(`ownershipOffers/${stationId}`);
      h.deleteDoc(`publicStations/${stationId}`);
      h.updateDocFields(`stations/${stationId}`, {
        deletedAt: at,
        visibility: "private",
        updatedAt: at,
      });
      await h.stations().settleStationStorage(stationId);
    },
    async restoreStation(stationId) {
      const s = mine(stationId);
      const back: v2.Station = { ...s, updatedAt: h.now() };
      delete back.deletedAt;
      h.putDoc(`stations/${stationId}`, back);
      await h.stations().settleStationStorage(stationId);
    },
    async listDeletedStations() {
      const uid = h.requireUid();
      return filtered(
        h.listDocs("stations", v2.StationSchema),
        (s) => s.ownerUid === uid && s.deletedAt !== undefined,
      );
    },
  };
}

// ── Firebase ─────────────────────────────────────────────────────────────────────────────────

export interface FirebaseOwnershipHelpers {
  readonly fs: Firestore;
  readonly rt: Database;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  requireUid(): string;
  now(): number;
  getParsed<T>(ref: DocumentReference, schema: { parse(value: unknown): T }): Promise<T | null>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
  createStrict(writes: readonly [ref: DocumentReference, data: object][]): Promise<void>;
  stations(): Pick<StationsApi & StorageApi, "claimStationMirror" | "settleStationStorage">;
}

/** A denied read of a document that may simply not exist (the rules read `resource.data`). */
async function nullIfDenied<T>(read: () => Promise<T | null>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    const mapped = mapError(error);
    if (mapped.code === "permission-denied") return null;
    throw mapped;
  }
}

export function firebaseOwnership(h: FirebaseOwnershipHelpers): OwnershipApi {
  const { fs, rt, guard } = h;
  const stationRef = (id: string) => doc(fs, "stations", id);
  const offerRef = (id: string) => doc(fs, "ownershipOffers", id);
  const mirror = (id: string, fields: object) => rtUpdate(rtRef(rt, `stationAccess/${id}`), fields);

  const station = async (id: string): Promise<v2.Station> => {
    const s = await h.getParsed(stationRef(id), v2.StationSchema);
    if (s === null) throw new DataProviderError("not-found");
    return s;
  };

  /**
   * Gives up the caller's own rights in the mirror. When an earlier attempt already did, the rules
   * deny the repeat; Firestore, written next, then decides whether the caller may continue.
   */
  const yieldMirror = async (id: string, fields: object): Promise<void> => {
    try {
      await mirror(id, fields);
    } catch (error) {
      const mapped = mapError(error);
      if (mapped.code !== "permission-denied") throw mapped;
    }
  };

  /** Station owner change plus its immutable record, as one transaction. */
  const move = (stationId: string, to: string): Promise<void> =>
    runTransaction(fs, async (tx) => {
      const snap = await tx.get(stationRef(stationId));
      if (!snap.exists()) throw new DataProviderError("not-found");
      const s = parseStored(v2.StationSchema, snap.data());
      if (s.ownerUid === to) return;
      const id = newTransferId();
      const at = h.now();
      tx.set(doc(fs, "ownershipTransfers", id), {
        schemaVersion: 2,
        id,
        stationId,
        from: s.ownerUid,
        to,
        createdAt: at,
      });
      tx.update(stationRef(stationId), { ownerUid: to, transferId: id, updatedAt: at });
    });

  const byOwner = (uid: string) =>
    h.listParsed(query(collection(fs, "stations"), where("ownerUid", "==", uid)), v2.StationSchema);

  return {
    offerOwnership: (stationId, toUid) =>
      guard(async () => {
        parseInput(v2.UidSchema, toUid);
        const s = await station(stationId);
        if (toUid === s.ownerUid) throw new DataProviderError("invalid-argument");
        const pending = await nullIfDenied(() =>
          h.getParsed(offerRef(stationId), v2.OwnershipOfferSchema),
        );
        if (pending !== null) {
          if (pending.to !== toUid) throw new DataProviderError("conflict");
          // An earlier attempt may have been cut before the mirror let the recipient accept.
          await mirror(stationId, { pendingOwner: toUid });
          return;
        }
        await h.createStrict([
          [
            offerRef(stationId),
            {
              schemaVersion: 2,
              stationId,
              stationName: s.name,
              from: s.ownerUid,
              to: toUid,
              createdAt: h.now(),
            },
          ],
        ]);
        try {
          await mirror(stationId, { pendingOwner: toUid });
        } catch (error) {
          await deleteDoc(offerRef(stationId)).catch((undo: unknown) => {
            throw new DataProviderError("internal", {
              message: "The offer could not be completed or withdrawn; repeat it.",
              cause: new AggregateError([error, undo]),
            });
          });
          throw mapError(error);
        }
      }),
    getOwnershipOffer: (stationId) =>
      guard(() => nullIfDenied(() => h.getParsed(offerRef(stationId), v2.OwnershipOfferSchema))),
    listOffersToMe: () =>
      guard(() =>
        h.listParsed(
          query(collection(fs, "ownershipOffers"), where("to", "==", h.requireUid())),
          v2.OwnershipOfferSchema,
        ),
      ),
    removeOwnershipOffer: (stationId) =>
      guard(async () => {
        const o = await nullIfDenied(() =>
          h.getParsed(offerRef(stationId), v2.OwnershipOfferSchema),
        );
        if (o === null) return;
        await yieldMirror(stationId, { pendingOwner: null });
        await deleteDoc(offerRef(stationId));
      }),
    acceptOwnership: (stationId) =>
      guard(async () => {
        const uid = h.requireUid();
        const offer = await nullIfDenied(() =>
          h.getParsed(offerRef(stationId), v2.OwnershipOfferSchema),
        );
        // The recipient of an offer cannot read the station yet, so the new owner is written from
        // the offer; a repeat after the batch finds no offer and only finishes the later steps.
        if (offer !== null) {
          // Without this, the station would be theirs while its data stayed with the former owner.
          const pending = await rtGet(rtRef(rt, `stationAccess/${stationId}`)).then(
            (snap) => snap.child("pendingOwner").val() as unknown,
          );
          if (pending !== uid) throw new DataProviderError("permission-denied");
          const id = newTransferId();
          const at = h.now();
          const commit = async (from: string): Promise<void> => {
            const batch = writeBatch(fs);
            batch.set(doc(fs, "ownershipTransfers", id), {
              schemaVersion: 2,
              id,
              stationId,
              from,
              to: uid,
              createdAt: at,
            });
            batch.update(stationRef(stationId), { ownerUid: uid, transferId: id, updatedAt: at });
            batch.delete(offerRef(stationId));
            await batch.commit();
          };
          try {
            await commit(offer.from);
          } catch (error) {
            // The author may have left the station to custody after offering it.
            if (mapError(error).code !== "permission-denied" || offer.from === v2.CUSTODY_UID)
              throw mapError(error);
            await commit(v2.CUSTODY_UID);
          }
        } else if ((await station(stationId)).ownerUid !== uid) {
          throw new DataProviderError("permission-denied");
        }
        await deleteDoc(doc(fs, "stations", stationId, "members", uid));
        await h.stations().claimStationMirror(stationId);
        const devices = await h.listParsed(
          query(collection(fs, "devices"), where("stationId", "==", stationId)),
          v2.DeviceSchema,
        );
        await Promise.all(
          devices.items
            .filter((d) => d.ownerUid !== uid)
            .map((d) => updateDoc(doc(fs, "devices", d.id), { ownerUid: uid })),
        );
        await h.stations().settleStationStorage(stationId);
      }),
    leaveToCustody: (stationId) =>
      guard(async () => {
        const uid = h.requireUid();
        const s = await station(stationId);
        if (s.ownerUid === v2.CUSTODY_UID) return;
        if (s.ownerUid !== uid) throw new DataProviderError("permission-denied");
        if (s.deletedAt === undefined) {
          await yieldMirror(stationId, { ownerUid: v2.CUSTODY_UID });
        } else {
          // Already in the custody mirror since the deletion; drop the right to restore it.
          await yieldMirror(stationId, { pendingOwner: null });
        }
        await move(stationId, v2.CUSTODY_UID);
        await h.stations().settleStationStorage(stationId, v2.CUSTODY_UID);
      }),
    listCustodyStations: () => guard(() => byOwner(v2.CUSTODY_UID)),
    deleteStation: (stationId) =>
      guard(async () => {
        const uid = h.requireUid();
        const s = await station(stationId);
        if (s.deletedAt !== undefined) return;
        await yieldMirror(stationId, {
          ownerUid: v2.CUSTODY_UID,
          pendingOwner: s.ownerUid === v2.CUSTODY_UID ? null : uid,
          public: false,
          editors: null,
          viewers: null,
        });
        const at = h.now();
        const batch = writeBatch(fs);
        batch.update(stationRef(stationId), {
          deletedAt: at,
          visibility: "private",
          updatedAt: at,
        });
        if (isPublic(s)) batch.delete(doc(fs, "publicStations", stationId));
        const offer = await nullIfDenied(() =>
          h.getParsed(offerRef(stationId), v2.OwnershipOfferSchema),
        );
        if (offer !== null) batch.delete(offerRef(stationId));
        await batch.commit();
        await h.stations().settleStationStorage(stationId);
      }),
    restoreStation: (stationId) =>
      guard(async () => {
        const s = await station(stationId);
        await h.stations().claimStationMirror(stationId);
        if (s.deletedAt === undefined) return;
        await updateDoc(stationRef(stationId), { deletedAt: deleteField(), updatedAt: h.now() });
        await h.stations().settleStationStorage(stationId);
      }),
    listDeletedStations: () =>
      guard(async () => filtered(await byOwner(h.requireUid()), (s) => s.deletedAt !== undefined)),
  };
}

/**
 * Complete recordings and the space they use (spec 0108). Every change to a piece is one batch with
 * its station's counters, the charged person's and the total; the rules verify the arithmetic.
 */
import {
  Bytes,
  collection,
  deleteDoc,
  deleteField,
  doc,
  increment,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
} from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { DataProviderError, mapError, parseInput, parseStored } from "./errors.js";
import type { StationsApi } from "./interface.js";
import type { ListResult } from "./quarantine.js";

export interface RawPieceUpload {
  readonly piece: v2.RawPiece;
  /** The compressed text; its length is `piece.bytes`. */
  readonly data: Uint8Array;
}

/** `person-full` / `total-full`: not stored, nothing lost; try again when there is room. */
export type RawPieceResult = "stored" | "duplicate" | "person-full" | "total-full";

export interface StorageOverview {
  bytes: number;
  limitBytes: number;
  /** The user's stations that hold pieces, largest first. */
  stations: { stationId: string; name: string; bytes: number; trashBytes: number }[];
}

export interface StorageApi {
  /**
   * Whoever records chooses; the agent follows within minutes. Choosing what is already chosen
   * changes nothing: `recordingSince` keeps the moment complete recording began.
   */
  setRecordingMode(streamId: string, mode: v2.RecordingMode): Promise<void>;
  /** Stores one piece. Fails with `conflict` when its id holds different lines. */
  putRawPiece(upload: RawPieceUpload): Promise<RawPieceResult>;
  /** Pieces of a stream, trash included, oldest first; never their contents. */
  listRawPieces(streamId: string, options?: { fromTs?: number }): Promise<ListResult<v2.RawPiece>>;
  /** The compressed text of one piece. */
  getRawPieceData(streamId: string, pieceId: string): Promise<Uint8Array>;
  /** Owner only: to the trash for 30 days, out of the person's space. */
  trashRawPiece(streamId: string, pieceId: string): Promise<void>;
  /** Owner only: back from the trash; `person-full` when it no longer fits. */
  restoreRawPiece(streamId: string, pieceId: string): Promise<"restored" | "person-full">;
  /** The signed-in user's space. */
  getStorageOverview(): Promise<StorageOverview>;
  /**
   * Charges a station's pieces to whoever owns it now. Can be repeated. `payer` is given by a former
   * owner, who can no longer read the station.
   */
  settleStationStorage(stationId: string, payer?: string): Promise<void>;
  /** The user's own project (spec 0109), or null. */
  getOwnStorage(): Promise<v2.OwnStorageLink | null>;
  /** Saves it, or forgets it with null; the recordings already there are not touched. */
  setOwnStorage(link: Pick<v2.OwnStorageLink, "apiKey" | "projectId"> | null): Promise<void>;
  /** Admins only. */
  setStorageLimit(uid: string, limitBytes: number): Promise<void>;
}

/** Who is charged for a station (spec 0108 FR7). */
export const payerOf = (s: Pick<v2.Station, "ownerUid" | "deletedAt">): string =>
  s.deletedAt === undefined ? s.ownerUid : v2.CUSTODY_UID;

function overview(
  use: v2.StorageUse | null,
  stations: readonly v2.Station[],
  storage: readonly (v2.StationStorage | null)[],
): StorageOverview {
  return {
    bytes: use?.bytes ?? 0,
    limitBytes: use?.limitBytes ?? v2.PERSON_SPACE_BYTES,
    stations: stations
      .flatMap((s, i) => {
        const x = storage[i];
        return x === null || x === undefined || x.bytes + x.trashBytes === 0
          ? []
          : [{ stationId: s.id, name: s.name, bytes: x.bytes, trashBytes: x.trashBytes }];
      })
      .sort((a, b) => b.bytes - a.bytes),
  };
}

function ownLink(
  uid: string,
  link: Pick<v2.OwnStorageLink, "apiKey" | "projectId">,
  updatedAt: number,
): v2.OwnStorageLink {
  const r = v2.OwnStorageLinkSchema.safeParse({ uid, kind: "firebase", ...link, updatedAt });
  if (!r.success) throw new DataProviderError("invalid-argument", { cause: r.error });
  return r.data;
}

const fits = (
  payer: string,
  bytes: number,
  use: v2.StorageUse | null,
  total: number,
): RawPieceResult | null => {
  if (total + bytes > v2.TOTAL_SPACE_BYTES) return "total-full";
  if (
    payer !== v2.CUSTODY_UID &&
    (use?.bytes ?? 0) + bytes > (use?.limitBytes ?? v2.PERSON_SPACE_BYTES)
  )
    return "person-full";
  return null;
};

// ── Memory ───────────────────────────────────────────────────────────────────────────────────

export interface MemoryStorageHelpers {
  requireUid(): string;
  now(): number;
  getDocOrNull<T>(path: string, schema: { parse(v: unknown): T }): T | null;
  putDoc(path: string, value: unknown): void;
  hasDoc(path: string): boolean;
  deleteDoc(path: string): void;
  listDocs<T>(prefix: string, schema: { parse(v: unknown): T }): ListResult<T>;
  stations(): Pick<StationsApi, "listMyStations">;
}

const BytesSchema = {
  parse(v: unknown): Uint8Array {
    // `isView`, not `instanceof`: a cloned array can come from another realm (jsdom).
    if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    throw new Error("not bytes");
  },
};

export function memoryStorage(h: MemoryStorageHelpers): StorageApi {
  const stream = (id: string): v2.Stream => {
    const s = h.getDocOrNull(`streams/${id}`, v2.StreamSchema);
    if (s === null) throw new DataProviderError("not-found");
    return s;
  };
  const station = (id: string): v2.Station => {
    const s = h.getDocOrNull(`stations/${id}`, v2.StationSchema);
    if (s === null) throw new DataProviderError("not-found");
    return s;
  };
  const storageOf = (sid: string) =>
    h.getDocOrNull(`stationStorage/${sid}`, v2.StationStorageSchema);
  const useOf = (uid: string) => h.getDocOrNull(`storageUse/${uid}`, v2.StorageUseSchema);
  const total = (): number =>
    h.getDocOrNull("storageTotals/all", v2.StorageTotalSchema)?.bytes ?? 0;
  const count = (piece: v2.RawPiece, sid: string, live: number, trash: number): void => {
    const at = h.now();
    const before = storageOf(sid);
    const payer = payerOf(station(sid));
    h.putDoc(`stationStorage/${sid}`, {
      schemaVersion: 2,
      stationId: sid,
      payer,
      bytes: (before?.bytes ?? 0) + live,
      trashBytes: (before?.trashBytes ?? 0) + trash,
      lastStream: piece.streamId,
      lastPiece: piece.id,
      updatedAt: at,
    });
    const use = useOf(payer);
    h.putDoc(`storageUse/${payer}`, {
      ...use,
      uid: payer,
      bytes: (use?.bytes ?? 0) + live,
      updatedAt: at,
    });
    h.putDoc("storageTotals/all", { bytes: total() + live + trash, stationId: sid, updatedAt: at });
  };
  const settle = (sid: string): void => {
    const s = storageOf(sid);
    const payer = payerOf(station(sid));
    if (s === null || s.payer === payer) return;
    const at = h.now();
    for (const [uid, by] of [
      [s.payer, -s.bytes],
      [payer, s.bytes],
    ] as const) {
      const use = useOf(uid);
      h.putDoc(`storageUse/${uid}`, { ...use, uid, bytes: (use?.bytes ?? 0) + by, updatedAt: at });
    }
    h.putDoc(`stationStorage/${sid}`, { ...s, payer, updatedAt: at });
  };
  const pieceOf = (streamId: string, id: string): v2.RawPiece => {
    const p = h.getDocOrNull(`streams/${streamId}/raw/${id}`, v2.RawPieceSchema);
    if (p === null) throw new DataProviderError("not-found");
    return p;
  };
  return {
    async setRecordingMode(streamId, mode) {
      const s: v2.Stream = { ...stream(streamId) };
      if ((s.recording ?? "simplified") === mode) return;
      delete s.recording;
      delete s.recordingSince;
      h.putDoc(
        `streams/${streamId}`,
        mode === "complete" ? { ...s, recording: "complete", recordingSince: h.now() } : s,
      );
    },
    async putRawPiece({ piece: input, data }) {
      h.requireUid();
      const piece = parseInput(v2.RawPieceSchema, input);
      if (data.length !== piece.bytes) throw new DataProviderError("invalid-argument");
      const path = `streams/${piece.streamId}/raw/${piece.id}`;
      const existing = h.getDocOrNull(path, v2.RawPieceSchema);
      if (existing !== null) {
        if (existing.sha256 !== piece.sha256) throw new DataProviderError("conflict");
        return "duplicate";
      }
      const sid = stream(piece.streamId).stationId;
      settle(sid);
      const payer = payerOf(station(sid));
      const full = fits(payer, piece.bytes, useOf(payer), total());
      if (full !== null) return full;
      count(piece, sid, piece.bytes, 0);
      h.putDoc(path, piece);
      h.putDoc(`${path}/contents/v1`, data);
      return "stored";
    },
    async listRawPieces(streamId, { fromTs = 0 } = {}) {
      const all = h.listDocs(`streams/${streamId}/raw`, v2.RawPieceSchema);
      return {
        ...all,
        items: all.items.filter((p) => p.fromTs >= fromTs).sort((a, b) => a.fromTs - b.fromTs),
      };
    },
    async getRawPieceData(streamId, pieceId) {
      const data = h.getDocOrNull(`streams/${streamId}/raw/${pieceId}/contents/v1`, BytesSchema);
      if (data === null) throw new DataProviderError("not-found");
      return data;
    },
    async trashRawPiece(streamId, pieceId) {
      const p = pieceOf(streamId, pieceId);
      if (p.trashedAt !== undefined) return;
      const sid = stream(streamId).stationId;
      settle(sid);
      count(p, sid, -p.bytes, p.bytes);
      h.putDoc(`streams/${streamId}/raw/${pieceId}`, { ...p, trashedAt: h.now() });
    },
    async restoreRawPiece(streamId, pieceId) {
      const p = { ...pieceOf(streamId, pieceId) };
      if (p.trashedAt === undefined) return "restored";
      const sid = stream(streamId).stationId;
      settle(sid);
      const payer = payerOf(station(sid));
      if (fits(payer, p.bytes, useOf(payer), 0) !== null) return "person-full";
      count(p, sid, p.bytes, -p.bytes);
      delete p.trashedAt;
      h.putDoc(`streams/${streamId}/raw/${pieceId}`, p);
      return "restored";
    },
    async getStorageOverview() {
      const uid = h.requireUid();
      const mine = (await h.stations().listMyStations()).items;
      return overview(
        useOf(uid),
        mine,
        mine.map((s) => storageOf(s.id)),
      );
    },
    async settleStationStorage(stationId) {
      settle(stationId);
    },
    async getOwnStorage() {
      return h.getDocOrNull(`ownStorage/${h.requireUid()}`, v2.OwnStorageLinkSchema);
    },
    async setOwnStorage(link) {
      const uid = h.requireUid();
      if (link === null) h.deleteDoc(`ownStorage/${uid}`);
      else h.putDoc(`ownStorage/${uid}`, ownLink(uid, link, h.now()));
    },
    async setStorageLimit(uid, limitBytes) {
      if (!h.hasDoc(`admins/${h.requireUid()}`)) throw new DataProviderError("permission-denied");
      h.putDoc(`storageUse/${uid}`, {
        uid,
        bytes: useOf(uid)?.bytes ?? 0,
        limitBytes,
        updatedAt: h.now(),
      });
    },
  };
}

// ── Firebase ─────────────────────────────────────────────────────────────────────────────────

export interface FirebaseStorageHelpers {
  readonly fs: Firestore;
  guard<T>(operation: () => Promise<T>): Promise<T>;
  requireUid(): string;
  now(): number;
  serverDoc(ref: DocumentReference): Promise<DocumentSnapshot>;
  getParsed<T>(ref: DocumentReference, schema: { parse(value: unknown): T }): Promise<T | null>;
  listParsed<T>(q: Query, schema: { parse(value: unknown): T }): Promise<ListResult<T>>;
  stations(): Pick<StationsApi, "listMyStations">;
}

export function firebaseStorage(h: FirebaseStorageHelpers): StorageApi {
  const { fs, guard } = h;
  const at = {
    station: (id: string) => doc(fs, "stations", id),
    stream: (id: string) => doc(fs, "streams", id),
    piece: (s: string, id: string) => doc(fs, "streams", s, "raw", id),
    contents: (s: string, id: string) => doc(fs, "streams", s, "raw", id, "contents", "v1"),
    storage: (sid: string) => doc(fs, "stationStorage", sid),
    use: (uid: string) => doc(fs, "storageUse", uid),
    total: doc(fs, "storageTotals", "all"),
  };

  const placeOf = async (streamId: string): Promise<{ sid: string; payer: string }> => {
    const stream = await h.getParsed(at.stream(streamId), v2.StreamSchema);
    if (stream === null) throw new DataProviderError("not-found");
    const station = await h.getParsed(at.station(stream.stationId), v2.StationSchema);
    if (station === null) throw new DataProviderError("not-found");
    return { sid: station.id, payer: payerOf(station) };
  };

  /** Moves the charge when the station changed hands; one read when it did not. */
  const settle = async (sid: string, payer: string): Promise<void> => {
    const s = await h.getParsed(at.storage(sid), v2.StationStorageSchema);
    if (s === null || s.payer === payer) return;
    await runTransaction(fs, async (tx) => {
      const snap = await tx.get(at.storage(sid));
      const now = parseStored(v2.StationStorageSchema, snap.data());
      if (now.payer === payer) return;
      const updatedAt = h.now();
      tx.update(at.storage(sid), { payer, updatedAt });
      for (const [uid, by] of [
        [now.payer, -now.bytes],
        [payer, now.bytes],
      ] as const)
        tx.set(at.use(uid), { uid, bytes: increment(by), updatedAt }, { merge: true });
      tx.set(at.total, { bytes: increment(0), stationId: sid, updatedAt }, { merge: true });
    });
  };

  const space = async (
    payer: string,
    bytes: number,
    adds: number,
  ): Promise<RawPieceResult | null> => {
    const [use, total] = await Promise.all([
      h.getParsed(at.use(payer), v2.StorageUseSchema),
      h.getParsed(at.total, v2.StorageTotalSchema),
    ]);
    return fits(payer, bytes, use, (total?.bytes ?? 0) + adds - bytes);
  };

  /** The batch with the three counters; the caller adds the piece itself. */
  const counted = (
    piece: Pick<v2.RawPiece, "streamId" | "id">,
    sid: string,
    payer: string,
    live: number,
    trash: number,
  ) => {
    const updatedAt = h.now();
    const batch = writeBatch(fs);
    batch.set(
      at.storage(sid),
      {
        schemaVersion: 2,
        stationId: sid,
        payer,
        bytes: increment(live),
        trashBytes: increment(trash),
        lastStream: piece.streamId,
        lastPiece: piece.id,
        updatedAt,
      },
      { merge: true },
    );
    batch.set(at.use(payer), { uid: payer, bytes: increment(live), updatedAt }, { merge: true });
    batch.set(
      at.total,
      { bytes: increment(live + trash), stationId: sid, updatedAt },
      { merge: true },
    );
    return batch;
  };

  const pieceOf = async (streamId: string, id: string): Promise<v2.RawPiece> => {
    const p = await h.getParsed(at.piece(streamId, id), v2.RawPieceSchema);
    if (p === null) throw new DataProviderError("not-found");
    return p;
  };

  return {
    setRecordingMode: (streamId, mode) =>
      guard(async () => {
        const stream = await h.getParsed(at.stream(streamId), v2.StreamSchema);
        if (stream === null) throw new DataProviderError("not-found");
        if ((stream.recording ?? "simplified") === mode) return;
        await updateDoc(
          at.stream(streamId),
          mode === "complete"
            ? { recording: "complete", recordingSince: h.now() }
            : { recording: deleteField(), recordingSince: deleteField() },
        );
      }),
    putRawPiece: ({ piece: input, data }) =>
      guard(async () => {
        const piece = parseInput(v2.RawPieceSchema, input);
        if (data.length !== piece.bytes) throw new DataProviderError("invalid-argument");
        const same = async (): Promise<boolean> => {
          const existing = await h.getParsed(at.piece(piece.streamId, piece.id), v2.RawPieceSchema);
          if (existing === null) return false;
          if (existing.sha256 !== piece.sha256) throw new DataProviderError("conflict");
          return true;
        };
        if (await same()) return "duplicate";
        const { sid, payer } = await placeOf(piece.streamId);
        await settle(sid, payer);
        const full = await space(payer, piece.bytes, piece.bytes);
        if (full !== null) return full;
        const batch = counted(piece, sid, payer, piece.bytes, 0);
        batch.set(at.piece(piece.streamId, piece.id), piece);
        batch.set(at.contents(piece.streamId, piece.id), { data: Bytes.fromUint8Array(data) });
        try {
          await batch.commit();
        } catch (error) {
          // Another upload may have taken the room, or stored this same piece, in between.
          if (mapError(error).code !== "permission-denied") throw error;
          if (await same()) return "duplicate";
          const now = await space(payer, piece.bytes, piece.bytes);
          if (now === null) throw error;
          return now;
        }
        return "stored";
      }),
    listRawPieces: (streamId, { fromTs = 0 } = {}) =>
      guard(() =>
        h.listParsed(
          query(
            collection(fs, "streams", streamId, "raw"),
            where("fromTs", ">=", fromTs),
            orderBy("fromTs"),
          ),
          v2.RawPieceSchema,
        ),
      ),
    getRawPieceData: (streamId, pieceId) =>
      guard(async () => {
        const snap = await h.serverDoc(at.contents(streamId, pieceId));
        const data: unknown = snap.get("data");
        if (!(data instanceof Bytes)) throw new DataProviderError("not-found");
        return data.toUint8Array();
      }),
    trashRawPiece: (streamId, pieceId) =>
      guard(async () => {
        const p = await pieceOf(streamId, pieceId);
        if (p.trashedAt !== undefined) return;
        const { sid, payer } = await placeOf(streamId);
        await settle(sid, payer);
        const batch = counted(p, sid, payer, -p.bytes, p.bytes);
        batch.update(at.piece(streamId, pieceId), { trashedAt: h.now() });
        await batch.commit();
      }),
    restoreRawPiece: (streamId, pieceId) =>
      guard(async () => {
        const p = await pieceOf(streamId, pieceId);
        if (p.trashedAt === undefined) return "restored";
        const { sid, payer } = await placeOf(streamId);
        await settle(sid, payer);
        if ((await space(payer, p.bytes, 0)) !== null) return "person-full";
        const batch = counted(p, sid, payer, p.bytes, -p.bytes);
        batch.update(at.piece(streamId, pieceId), { trashedAt: deleteField() });
        await batch.commit();
        return "restored";
      }),
    getStorageOverview: async () => {
      const uid = h.requireUid();
      const mine = (await h.stations().listMyStations()).items;
      return guard(async () => {
        const [use, ...storage] = await Promise.all([
          h.getParsed(at.use(uid), v2.StorageUseSchema),
          ...mine.map((s) => h.getParsed(at.storage(s.id), v2.StationStorageSchema)),
        ]);
        return overview(use, mine, storage);
      });
    },
    settleStationStorage: (stationId, known) =>
      guard(async () => {
        if (known !== undefined) return settle(stationId, known);
        const station = await h.getParsed(at.station(stationId), v2.StationSchema);
        if (station === null) throw new DataProviderError("not-found");
        await settle(stationId, payerOf(station));
      }),
    getOwnStorage: () =>
      guard(() => h.getParsed(doc(fs, "ownStorage", h.requireUid()), v2.OwnStorageLinkSchema)),
    setOwnStorage: (link) =>
      guard(async () => {
        const uid = h.requireUid();
        const ref = doc(fs, "ownStorage", uid);
        if (link === null) await deleteDoc(ref);
        else await setDoc(ref, ownLink(uid, link, h.now()));
      }),
    setStorageLimit: (uid, limitBytes) =>
      guard(async () => {
        const batch = writeBatch(fs);
        batch.set(
          at.use(uid),
          { uid, bytes: increment(0), limitBytes, updatedAt: h.now() },
          { merge: true },
        );
        await batch.commit();
      }),
  };
}

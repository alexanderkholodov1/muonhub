/**
 * Complete recordings in the cloud and the space they use (spec 0108). A piece is a gzip text of raw
 * lines; its contents live in their own document so that lists never download them.
 */
import { z } from "zod";
import { EpochMsSchema, SchemaVersionSchema, StationIdSchema, UidSchema } from "./primitives.js";
import { StreamIdSchema } from "./stream.js";

// Present in every runtime of MuonHub (browsers, Node); this package has no DOM types.
declare function btoa(data: string): string;
declare function atob(data: string): string;
declare const TextEncoder: new () => { encode(text: string): Uint8Array };
declare const TextDecoder: new () => { decode(bytes: Uint8Array): string };

/** Assigned to each person, in compressed bytes (about 35 days of one detector). */
export const PERSON_SPACE_BYTES = 100_000_000;
/** All people together, of the 1 GiB of the free tier. */
export const TOTAL_SPACE_BYTES = 700_000_000;
/** Below Firestore's 1 MiB per document, with room for the other fields. */
export const RAW_PIECE_MAX_BYTES = 900_000;
export const RAW_PIECE_MAX_LINES = 40_000;
export const RAW_PIECE_WINDOW_MS = 6 * 3_600_000;

export const RecordingModeSchema = z.enum(["simplified", "complete"]);
export type RecordingMode = z.infer<typeof RecordingModeSchema>;

/** Time of the first line and the session: the same lines always make the same id. */
export const RawPieceIdSchema = z.string().regex(/^\d{13}-[A-Za-z0-9_-]{1,64}$/);

/** `streams/{streamId}/raw/{id}` */
export const RawPieceSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    id: RawPieceIdSchema,
    streamId: StreamIdSchema,
    sessionId: z.string().min(1).max(64),
    /** Time of the first and of the last line. */
    fromTs: EpochMsSchema,
    toTs: EpochMsSchema,
    lines: z.number().int().positive().max(RAW_PIECE_MAX_LINES),
    /** Whole minutes that hold at least one line (to know what a conversion would lose). */
    minutes: z.number().int().nonnegative(),
    /** Compressed size. */
    bytes: z.number().int().positive().max(RAW_PIECE_MAX_BYTES),
    /** Of the uncompressed text. */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    createdAt: EpochMsSchema,
    /** Set while the piece is in the trash (30 days). */
    trashedAt: EpochMsSchema.optional(),
  })
  .refine((p) => p.toTs >= p.fromTs, { message: "toTs before fromTs", path: ["toTs"] });
export type RawPiece = z.infer<typeof RawPieceSchema>;

/** `stationStorage/{stationId}`: what a station's pieces take and who is charged for them. */
export const StationStorageSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  stationId: StationIdSchema,
  payer: UidSchema,
  bytes: z.number().int().nonnegative(),
  trashBytes: z.number().int().nonnegative(),
  /** The piece of the last change: the rules check the counters against it. */
  lastStream: StreamIdSchema,
  lastPiece: RawPieceIdSchema,
  updatedAt: EpochMsSchema,
});
export type StationStorage = z.infer<typeof StationStorageSchema>;

/** `storageUse/{uid}`: the sum over the stations charged to a person. */
export const StorageUseSchema = z.strictObject({
  uid: UidSchema,
  bytes: z.number().int().nonnegative(),
  /** Set by an admin; absent = `PERSON_SPACE_BYTES`. */
  limitBytes: z.number().int().nonnegative().optional(),
  updatedAt: EpochMsSchema,
});
export type StorageUse = z.infer<typeof StorageUseSchema>;

/** `storageTotals/all`: every piece stored, trash included. */
export const StorageTotalSchema = z.strictObject({
  bytes: z.number().int().nonnegative(),
  stationId: StationIdSchema,
  updatedAt: EpochMsSchema,
});
export type StorageTotal = z.infer<typeof StorageTotalSchema>;

/** `ownStorage/{uid}`: how to reach the person's own project (public values, never a password). */
export const OwnStorageLinkSchema = z.strictObject({
  uid: UidSchema,
  kind: z.literal("firebase"),
  apiKey: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/),
  projectId: z.string().regex(/^[a-z][a-z0-9-]{4,29}$/),
  updatedAt: EpochMsSchema,
});
export type OwnStorageLink = z.infer<typeof OwnStorageLinkSchema>;

export interface RawLineText {
  readonly ts: number;
  readonly text: string;
  /** The bytes as received, when `text` could not hold them exactly. */
  readonly bytes?: Uint8Array;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/**
 * The text of a piece, one row per line: milliseconds since the previous line (the first, since
 * `fromTs`), a tab, and the line as the detector sent it. A line that text cannot hold exactly has
 * an equals sign instead of the tab, then its bytes in base64.
 */
export function encodeRawLines(lines: readonly RawLineText[]): string {
  let previous = lines[0]?.ts ?? 0;
  let out = "";
  for (const line of lines) {
    const bytes =
      line.bytes ?? (/[\r\n]/.test(line.text) ? new TextEncoder().encode(line.text) : null);
    out += `${String(line.ts - previous)}${bytes === null ? `\t${line.text}` : `=${toBase64(bytes)}`}\n`;
    previous = line.ts;
  }
  return out;
}

export function decodeRawLines(text: string, fromTs: number): RawLineText[] {
  const out: RawLineText[] = [];
  let ts = fromTs;
  for (const row of text.split("\n")) {
    if (row === "") continue;
    const m = /^(-?\d+)([\t=])/.exec(row);
    if (m === null) throw new Error("invalid raw piece");
    ts += Number(m[1]);
    const rest = row.slice(m[0].length);
    if (m[2] === "\t") out.push({ ts, text: rest });
    else {
      const bytes = Uint8Array.from(atob(rest), (c: string) => c.charCodeAt(0));
      out.push({ ts, text: new TextDecoder().decode(bytes), bytes });
    }
  }
  return out;
}

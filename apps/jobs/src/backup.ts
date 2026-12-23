/**
 * Encrypted backup of everything MuonHub stores, and its restore (backlog B-M4-05, spec 0112).
 *
 * One file: JSON lines → gzip → age, for one or more public keys. This machine never holds a key
 * that opens it. The last line carries the counts, so a file cut short is never taken as whole; age
 * detects any change. Live events and heartbeats are not kept (minutes and hours are).
 */
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { Decrypter, Encrypter } from "age-encryption";
import type { App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import {
  DocumentReference,
  FieldPath,
  FieldValue,
  GeoPoint,
  Timestamp,
  getFirestore,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";

/** Every Firestore collection name; a test compares it with the security rules. */
export const COLLECTIONS = [
  "admins",
  "announcements",
  "assemblies",
  "audit",
  "calibrations",
  "contents",
  "days",
  "derived",
  "deviceTypes",
  "devices",
  "feedback",
  "jobLedger",
  "members",
  "muographyHours",
  "notifications",
  "ownStorage",
  "ownershipOffers",
  "ownershipTransfers",
  "plans",
  "publicProfiles",
  "publicStations",
  "raw",
  "recipes",
  "sessions",
  "stationStorage",
  "stations",
  "storageTotals",
  "storageUse",
  "streams",
  "usageReadings",
  "usernames",
  "users",
  "versions",
  "views",
] as const;
/** Realtime Database nodes: whole, and by stream. */
export const NODES = ["admins", "stationAccess", "streamStation"] as const;
export const SERIES_NODES = ["minutes", "sampledMinutes", "seismicEvents", "statusPublic"] as const;
/** On purpose not kept: they are replaced within minutes. */
export const NOT_KEPT = ["live", "status"] as const;

const PAGE = 500;
const SERIES_PAGE = 2000;
/** Bytes from which a document is restored alone. */
const LARGE = 200_000;

const LineSchema = z.discriminatedUnion("k", [
  z.strictObject({ k: z.literal("start"), v: z.literal(1), at: z.number(), project: z.string() }),
  z.strictObject({
    k: z.literal("user"),
    d: z.looseObject({ uid: z.string(), email: z.string().optional() }),
  }),
  z.strictObject({
    k: z.literal("fs"),
    p: z.string(),
    /** As `encode` writes it. */
    d: z.record(z.string(), z.unknown()),
  }),
  z.strictObject({ k: z.literal("rt"), p: z.string(), d: z.record(z.string(), z.unknown()) }),
  z.strictObject({ k: z.literal("end"), counts: z.record(z.string(), z.number()) }),
]);
export type BackupLine = z.infer<typeof LineSchema>;

/** Marks a value JSON does not have: `{ "$t": <type>, "v": … }`. */
const TAG = "$t";

/**
 * Every value Firestore can hold, as JSON. People write their own profile and settings, so a type
 * MuonHub itself never uses must not stop the backup of everybody.
 */
export function encode(value: unknown): unknown {
  const tag = (t: string, v: unknown): object => ({ [TAG]: t, v });
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number")
    return Number.isFinite(value) && !Object.is(value, -0)
      ? value
      : tag("number", Object.is(value, -0) ? "-0" : String(value));
  if (Array.isArray(value)) return value.map(encode);
  if (value instanceof Timestamp) return tag("time", [value.seconds, value.nanoseconds]);
  if (value instanceof GeoPoint) return tag("place", [value.latitude, value.longitude]);
  if (value instanceof DocumentReference) return tag("ref", value.path);
  if (value instanceof Uint8Array) return tag("bytes", Buffer.from(value).toString("base64"));
  if (typeof value === "object") {
    // A Firestore vector is known by its method only: its class is not exported.
    if ("toArray" in value && typeof value.toArray === "function")
      return tag("vector", (value.toArray() as number[]).map(encode));
    if (Object.getPrototypeOf(value) === Object.prototype) {
      const map = encodeFields(value);
      return TAG in map ? tag("map", map) : map;
    }
  }
  throw new Error(`a value of type ${typeof value} cannot be kept`);
}

const encodeFields = (d: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, encode(v)]));

/** The inverse of `encode`, for the project of `fs`. */
export function decode(value: unknown, fs: Firestore): unknown {
  if (Array.isArray(value)) return value.map((v) => decode(v, fs));
  if (typeof value !== "object" || value === null) return value;
  if (!(TAG in value)) return decodeFields(value, fs);
  const { [TAG]: type, v } = value as { [TAG]: unknown; v?: unknown };
  switch (type) {
    case "number":
      return Number(v);
    case "time":
      return new Timestamp(...(v as [number, number]));
    case "place":
      return new GeoPoint(...(v as [number, number]));
    case "ref":
      return fs.doc(String(v));
    case "bytes":
      return Buffer.from(String(v), "base64");
    case "vector":
      return FieldValue.vector(decode(v, fs) as number[]);
    case "map":
      return decodeFields(v as object, fs);
    default:
      throw new Error(`the backup holds a type this version does not know: ${String(type)}`);
  }
}

const decodeFields = (d: object, fs: Firestore): Record<string, unknown> =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, decode(v, fs)]));

const countKey = (line: BackupLine): string =>
  line.k === "fs"
    ? `fs/${line.p.split("/").at(-2) ?? ""}`
    : line.k === "rt"
      ? `rt/${line.p.split("/")[0] ?? ""}`
      : line.k;

/** Everything stored, line by line. */
export async function* readAll(app: App, project: string, now: number): AsyncGenerator<BackupLine> {
  const fs = getFirestore(app);
  const db = getDatabase(app);
  const counts: Record<string, number> = {};
  const counted = (line: BackupLine): BackupLine => {
    counts[countKey(line)] = (counts[countKey(line)] ?? 0) + 1;
    return line;
  };
  yield { k: "start", v: 1, at: now, project };
  let token: string | undefined;
  do {
    const page = await getAuth(app).listUsers(1000, token);
    for (const u of page.users)
      yield counted({
        k: "user",
        // Passwords are not here: after a restore each person asks for a new one.
        d: {
          uid: u.uid,
          ...(u.email === undefined ? {} : { email: u.email }),
          emailVerified: u.emailVerified,
          disabled: u.disabled,
          ...(u.displayName === undefined ? {} : { displayName: u.displayName }),
          // Who signs in with Google keeps doing so.
          providerData: u.providerData
            .filter((p) => p.providerId !== "password")
            .map((p) => ({ uid: p.uid, providerId: p.providerId, email: p.email })),
        },
      });
    token = page.pageToken;
  } while (token !== undefined);
  for (const name of COLLECTIONS) {
    let after: string | null = null;
    for (;;) {
      let q = fs.collectionGroup(name).orderBy(FieldPath.documentId()).limit(PAGE);
      if (after !== null) q = q.startAfter(fs.doc(after));
      const snap = await q.get();
      for (const doc of snap.docs) {
        yield counted({ k: "fs", p: doc.ref.path, d: encodeFields(doc.data()) });
      }
      if (snap.size < PAGE) break;
      after = snap.docs[snap.size - 1]!.ref.path;
    }
  }
  const streams: string[] = [];
  for (const node of NODES) {
    const value = (await db.ref(node).get()).val() as Record<string, unknown> | null;
    if (value === null) continue;
    if (node === "streamStation") streams.push(...Object.keys(value));
    yield counted({ k: "rt", p: node, d: value });
  }
  for (const node of SERIES_NODES)
    for (const id of streams) {
      let after: string | null = null;
      for (;;) {
        const base = db.ref(`${node}/${id}`).orderByKey().limitToFirst(SERIES_PAGE);
        const value = (
          await (after === null ? base : base.startAfter(after)).get()
        ).val() as Record<string, unknown> | null;
        if (value === null) break;
        const keys = Object.keys(value).sort();
        yield counted({ k: "rt", p: `${node}/${id}`, d: value });
        if (keys.length < SERIES_PAGE) break;
        after = keys[keys.length - 1]!;
      }
    }
  yield { k: "end", counts };
}

/** Writes the encrypted file; it has its final name only once it is complete. */
export async function writeBackup(
  lines: AsyncIterable<BackupLine>,
  recipients: readonly string[],
  file: string,
): Promise<Record<string, number>> {
  if (recipients.length === 0) throw new Error("a backup needs at least one age public key");
  const age = new Encrypter();
  for (const r of recipients) age.addRecipient(r);
  let counts: Record<string, number> | undefined;
  async function* text(): AsyncGenerator<string> {
    for await (const line of lines) {
      if (line.k === "end") counts = line.counts;
      yield `${JSON.stringify(line)}\n`;
    }
  }
  const part = `${file}.part`;
  try {
    const gzip = createGzip();
    const packed = pipeline(Readable.from(text()), gzip);
    // Handled below; without this, a failure while `encrypt` starts would end the process.
    packed.catch(() => undefined);
    const sealed = await age.encrypt(Readable.toWeb(gzip) as ReadableStream<Uint8Array>);
    await Promise.all([
      packed,
      sealed.pipeTo(Writable.toWeb(createWriteStream(part, { mode: 0o600 }))),
    ]);
    if (counts === undefined) throw new Error("the backup did not reach its end");
    await rename(part, file);
    return counts;
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

/** The lines of a backup; throws when it is cut short, changed, or not for this key. */
export async function* readBackup(file: string, identity: string): AsyncGenerator<BackupLine> {
  const age = new Decrypter();
  age.addIdentity(identity);
  const open = await age.decrypt(
    Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>,
  );
  const source = Readable.fromWeb(open as Parameters<typeof Readable.fromWeb>[0]);
  const gunzip = createGunzip();
  // An error upstream must end the reading, not leave it waiting.
  source.on("error", (e) => gunzip.destroy(e));
  const counts: Record<string, number> = {};
  let ended = false;
  for await (const text of createInterface({ input: source.pipe(gunzip), crlfDelay: Infinity })) {
    const line = LineSchema.parse(JSON.parse(text));
    if (line.k === "end") {
      const keys = new Set([...Object.keys(counts), ...Object.keys(line.counts)]);
      for (const k of keys)
        if (counts[k] !== line.counts[k]) throw new Error(`the backup is incomplete: ${k}`);
      ended = true;
    } else if (line.k !== "start") counts[countKey(line)] = (counts[countKey(line)] ?? 0) + 1;
    yield line;
  }
  if (!ended) throw new Error("the backup is cut short");
}

/** Reads the whole file and says what it holds; nothing is written anywhere. */
export async function checkBackup(
  file: string,
  identity: string,
): Promise<{ at: number; project: string; counts: Record<string, number> }> {
  let at = 0;
  let project = "";
  let counts: Record<string, number> = {};
  for await (const line of readBackup(file, identity)) {
    if (line.k === "start") ({ at, project } = line);
    if (line.k === "end") counts = line.counts;
  }
  return { at, project, counts };
}

/** Into an empty project only: it never mixes with, nor replaces, what is there. */
export async function restoreBackup(app: App, file: string, identity: string): Promise<void> {
  // Whole and readable before the first write.
  await checkBackup(file, identity);
  const fs = getFirestore(app);
  const db = getDatabase(app);
  const [users, anyDoc, access] = await Promise.all([
    getAuth(app).listUsers(1),
    fs.listCollections(),
    db.ref("stationAccess").limitToFirst(1).get(),
  ]);
  if (users.users.length > 0 || anyDoc.length > 0 || access.exists())
    throw new Error("the project is not empty: a backup is restored only into an empty one");
  const writer = fs.bulkWriter();
  const failed: string[] = [];
  let queued = 0;
  for await (const line of readBackup(file, identity)) {
    if (line.k === "user") {
      const r = await getAuth(app).importUsers([line.d as { uid: string }]);
      if (r.failureCount > 0) failed.push(`account ${line.d.uid}`);
    } else if (line.k === "fs") {
      const d = decodeFields(line.d, fs);
      // Large documents (recordings) go one by one: twenty together, as the writer groups them,
      // exceed the 10 MB Firestore takes in a request. The others are waited for now and then, to
      // bound the memory.
      const large = Buffer.byteLength(JSON.stringify(line.d)) > LARGE;
      const done = (large ? fs.doc(line.p).create(d) : writer.create(fs.doc(line.p), d)).catch(() =>
        failed.push(line.p),
      );
      if (large) await done;
      else if (++queued % 2000 === 0) await writer.flush();
    } else if (line.k === "rt") await db.ref(line.p).update(line.d);
  }
  await writer.close();
  if (failed.length > 0) throw new Error(`not restored: ${failed.slice(0, 10).join(", ")}`);
}

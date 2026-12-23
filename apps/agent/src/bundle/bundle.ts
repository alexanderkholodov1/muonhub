/**
 * Sealed session bundles (spec 0100 FR7): a station without a network writes what it would have
 * uploaded into a folder that is carried to a connected machine and imported there.
 *
 * A bundle is a folder of four files: `manifest.json`, `outbox.jsonl` (the pending upload items,
 * exactly as the uploader would send them), `sessions.jsonl` (each session with its time
 * provenance) and `clock.jsonl` (the clock events of the agent's log), sealed by `SHA256SUMS`
 * (the `sha256sum -c` format). Import refuses a bundle whose files do not match their sums, that
 * has extra or missing files, or an item of an unknown kind; it then enqueues the items in the local
 * outbox, where an item already there is a no-op. The uploader sends every outbox item to the stream
 * its agent is bound to, so import refuses a bundle with items of any other stream: the importing
 * agent must be bound to the bundle's stream. The server keeps minutes write-once, so a bundle
 * imported twice, or whose station later came online and uploaded by itself, adds nothing twice.
 * Validation of each payload is the uploader's, the same as for live data.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { OUTBOX_KINDS, type LocalStore, type OutboxKind, type SessionRow } from "../store/types.js";

export const BUNDLE_FORMAT = "muonhub-bundle";
export const BUNDLE_VERSION = 1;
const FILES = ["manifest.json", "outbox.jsonl", "sessions.jsonl", "clock.jsonl"] as const;
const SUMS = "SHA256SUMS";

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  createdAt: number;
  agentVersion: string;
  streamIds: string[];
  items: Record<OutboxKind, number>;
  sessions: {
    id: string;
    streamId: string;
    timeSource: string;
    startedAt: number;
    endedAt: number | null;
  }[];
}

interface BundleItem {
  streamId: string;
  kind: OutboxKind;
  ts: number;
  rev: number;
  sessionId: string | null;
  payload: string;
}

export class BundleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BundleError";
  }
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const jsonl = (rows: readonly unknown[]): string =>
  rows.map((r) => `${JSON.stringify(r)}\n`).join("");

/** Writes every pending upload item of the store into `dir` (created; must be empty). */
export function exportBundle(
  store: LocalStore,
  dir: string,
  o: { agentVersion: string; now: number },
): BundleManifest {
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    throw new BundleError(`${dir} is not empty`);
  }
  const items: BundleItem[] = [];
  const counts = Object.fromEntries(OUTBOX_KINDS.map((k) => [k, 0])) as Record<OutboxKind, number>;
  for (const kind of OUTBOX_KINDS) {
    for (const i of store.pendingItems(kind, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)) {
      items.push({
        streamId: i.streamId,
        kind,
        ts: i.ts,
        rev: i.rev,
        sessionId: i.sessionId,
        payload: i.payload,
      });
      counts[kind] += 1;
    }
  }
  if (items.length === 0) throw new BundleError("nothing is waiting to be uploaded");
  const streamIds = [...new Set(items.map((i) => i.streamId))].sort();
  const sessionIds = new Set(items.flatMap((i) => (i.sessionId === null ? [] : [i.sessionId])));
  const sessions: SessionRow[] = [...sessionIds].flatMap((id) => {
    const s = store.getSession(id);
    return s === null ? [] : [s];
  });
  const clock = store
    .recentEvents(100_000)
    .filter((e) => e.code.startsWith("clock"))
    .reverse();
  const manifest: BundleManifest = {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    createdAt: o.now,
    agentVersion: o.agentVersion,
    streamIds,
    items: counts,
    sessions: sessions.map((s) => ({
      id: s.id,
      streamId: s.streamId,
      timeSource: s.timeProvenance.source,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
    })),
  };
  const contents: Record<(typeof FILES)[number], string> = {
    "manifest.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "outbox.jsonl": jsonl(items),
    "sessions.jsonl": jsonl(sessions),
    "clock.jsonl": jsonl(clock),
  };
  mkdirSync(dir, { recursive: true });
  for (const name of FILES) writeFileSync(join(dir, name), contents[name], "utf8");
  writeFileSync(
    join(dir, SUMS),
    FILES.map((name) => `${sha256(contents[name])}  ${name}\n`).join(""),
    "utf8",
  );
  store.logEvent(
    "info",
    "bundle.exported",
    `bundle written to ${dir}`,
    { items: items.length },
    o.now,
  );
  return manifest;
}

/** Reads and checks a bundle folder; throws `BundleError` on any mismatch. */
export function readBundle(dir: string): { manifest: BundleManifest; items: BundleItem[] } {
  const present = readdirSync(dir).sort();
  const expected = [...FILES, SUMS].sort();
  if (present.join("|") !== expected.join("|")) {
    throw new BundleError(`a bundle holds exactly ${expected.join(", ")}`);
  }
  const sums = new Map<string, string>();
  for (const line of readFileSync(join(dir, SUMS), "utf8").split("\n")) {
    const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line.trim());
    if (m !== null) sums.set(m[2]!, m[1]!);
  }
  const text: Record<string, string> = {};
  for (const name of FILES) {
    text[name] = readFileSync(join(dir, name), "utf8");
    if (sums.get(name) !== sha256(text[name]))
      throw new BundleError(`${name} does not match its checksum`);
  }
  const manifest = JSON.parse(text["manifest.json"]!) as BundleManifest;
  if (manifest.format !== BUNDLE_FORMAT || manifest.version !== BUNDLE_VERSION) {
    throw new BundleError("not a MuonHub bundle of a version this agent reads");
  }
  const items = text["outbox.jsonl"]!.split("\n")
    .filter((l) => l.trim() !== "")
    .map((line, n): BundleItem => {
      let v: Partial<BundleItem>;
      try {
        v = JSON.parse(line) as Partial<BundleItem>;
      } catch {
        throw new BundleError(`outbox line ${n + 1} is not JSON`);
      }
      if (
        typeof v.streamId !== "string" ||
        !OUTBOX_KINDS.includes(v.kind as OutboxKind) ||
        !(Number.isSafeInteger(v.ts) && v.ts! >= 0) ||
        !(Number.isSafeInteger(v.rev) && v.rev! >= 0) ||
        typeof v.payload !== "string" ||
        !(v.sessionId === null || typeof v.sessionId === "string")
      ) {
        throw new BundleError(`outbox line ${n + 1} is not an upload item`);
      }
      return v as BundleItem;
    });
  const counted = OUTBOX_KINDS.reduce((s, k) => s + (manifest.items[k] ?? 0), 0);
  if (counted !== items.length) throw new BundleError("the manifest does not count the items");
  return { manifest, items };
}

/** Checks a bundle and enqueues its items; returns how many were new and how many already there. */
export function importBundle(
  store: LocalStore,
  dir: string,
  o: { streamId: string; now: number },
): { manifest: BundleManifest; added: number; alreadyThere: number } {
  const { manifest, items } = readBundle(dir);
  const foreign = items.find((i) => i.streamId !== o.streamId);
  if (foreign !== undefined) {
    throw new BundleError(
      `the bundle holds data of stream ${foreign.streamId}; this agent uploads to ${o.streamId}`,
    );
  }
  const now = o.now;
  let added = 0;
  store.transaction(() => {
    for (const i of items) {
      if (
        store.enqueue({
          streamId: i.streamId,
          kind: i.kind,
          ts: i.ts,
          rev: i.rev,
          sessionId: i.sessionId,
          payload: i.payload,
        })
      ) {
        added += 1;
      }
    }
  });
  store.logEvent(
    "info",
    "bundle.imported",
    `bundle read from ${dir}`,
    { added, total: items.length },
    now,
  );
  return { manifest, added, alreadyThere: items.length - added };
}

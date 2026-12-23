/**
 * Historical import (spec 0103 FR2, FR3, FR5): a detector file goes through the same classifier,
 * pipeline and minute aggregator as live data, into a local store of its own; the uploader then
 * sends it to a history stream.
 *
 * Staging is local and repeatable: the store is keyed by the file's SHA-256 and session ids derive
 * from it, so a second run resumes or adds nothing. The monotonic time of each line is its file
 * time (a file has no other clock), so the classifier sees no clock steps; a time that goes back
 * ends the session instead (nothing is derived across it).
 */
import { createHash } from "node:crypto";
import { createReadStream, openSync, readSync, closeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { createGunzip } from "node:zlib";
import type { Readable } from "node:stream";
import { v2 } from "@muonhub/shared";
import { MinuteAggregator } from "../aggregation/aggregator.js";
import { hourStartOf } from "../aggregation/summary.js";
import { ClockGate } from "../clock/clock.js";
import { MAX_LINE_CHARS } from "../framing/framer.js";
import { createParser } from "../parsing/parser.js";
import type { Reporter } from "../reporter.js";
import { LineClassifier } from "../session/classifier.js";
import { Pipeline } from "../session/pipeline.js";
import type { LocalStore } from "../store/types.js";
import {
  ImportError,
  LineTimer,
  detectFormat,
  type ImportAnchor,
  type ImportFormat,
} from "./formats.js";

/** A file under this share of parsed data lines is refused (as spec 0098 for live data). */
export const MIN_PARSED_SHARE = 0.8;
/** At most 75 % of the 20 000 daily Firestore writes of the free plan (ADR-005). */
export const MAX_FIRESTORE_WRITES = 15_000;
const DETECT_LINES = 50;

export interface StageOptions {
  file: string;
  fileSha256: string;
  store: LocalStore;
  reporter: Reporter;
  deviceType: v2.DeviceType;
  deviceId: string;
  streamId: string;
  agentVersion: string;
  /** Silence that breaks minute continuity (the agent's watchdog window). */
  gapMs: number;
  format?: ImportFormat;
  utcOffsetMin?: number;
  start?: number;
  /** Asked now and then; false stops the import before the disk is full. */
  roomLeft?: () => Promise<boolean>;
}

export interface StageReport {
  format: ImportFormat;
  anchor: ImportAnchor;
  /** Detector lines read (timed or not); comments and format headers excluded. */
  dataLines: number;
  parsedLines: number;
  /** Lines whose time cannot be known (after a device reset in a detector log). */
  untimedLines: number;
  firstTs: number | null;
  lastTs: number | null;
  sessions: number;
  minutes: number;
  discardedPartialMinutes: number;
  hours: number;
  /** Firestore writes the upload costs: the stream, three per session, one per hour. */
  firestoreWrites: number;
  /** The first session's id, by which a later run recognises what is already imported. */
  firstSession?: string;
}

/** SHA-256 of the file's content (decompressed), so a file and its gzip copy are the same file. */
export async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of openText(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export function openText(path: string): Readable {
  const head = Buffer.alloc(2);
  const fd = openSync(path, "r");
  try {
    readSync(fd, head, 0, 2, 0);
  } finally {
    closeSync(fd);
  }
  const raw = createReadStream(path);
  // gzip by its magic bytes, whatever the file is called.
  return head[0] === 0x1f && head[1] === 0x8b ? raw.pipe(createGunzip()) : raw;
}

/**
 * The lines of a text (LF, CRLF or CR). Of a line longer than the live limit only one character more
 * than the limit is kept: a file without line ends, or a gzip bomb, never fills the memory.
 */
export async function* textLines(source: AsyncIterable<unknown>): AsyncGenerator<string> {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  for await (const chunk of source) {
    // A final CR waits: its LF may come in the next chunk.
    const parts = (rest + decoder.write(chunk as Buffer)).split(/\r\n|\n|\r(?!$)/);
    rest = parts.pop() ?? "";
    for (const line of parts) yield line.slice(0, MAX_LINE_CHARS + 1);
    if (rest.length > MAX_LINE_CHARS + 1) {
      rest = rest.slice(0, MAX_LINE_CHARS + 1) + (rest.endsWith("\r") ? "\r" : "");
    }
  }
  rest = (rest + decoder.end()).replace(/\r$/, "");
  if (rest !== "") yield rest.slice(0, MAX_LINE_CHARS + 1);
}

/** Whether the file is JSON (a v5 database export), by its first character. */
export async function isJson(path: string): Promise<boolean> {
  for await (const chunk of openText(path)) {
    const text = (chunk as Buffer).toString("utf8").trimStart();
    if (text !== "") return text.startsWith("{");
  }
  return false;
}

/** Session ids of an import: derived from the file, so a second run writes the same ids. */
export function importSessionIds(fileSha256: string): () => string {
  let n = 0;
  return () => `imp${fileSha256.slice(0, 20)}s${String(n++).padStart(4, "0")}`;
}

function rolloverMs(deviceType: v2.DeviceType): number | null {
  const bits = deviceType.timeSource.rolloverBits;
  if (bits === undefined) return null;
  const kind = deviceType.timeSource.kind;
  return 2 ** bits * (kind === "deviceS" ? 1000 : kind === "deviceUs" ? 0.001 : 1);
}

/** Reads the file through the live pipeline into the import's store; nothing is uploaded. */
export async function stageFile(o: StageOptions): Promise<StageReport> {
  if (o.deviceType.sampling !== undefined || v2.isMultichannelHitType(o.deviceType)) {
    throw new ImportError(`device type ${o.deviceType.id} is not an event stream: not importable`);
  }
  const parser = createParser(o.deviceType);
  const lines = textLines(openText(o.file));
  const head: string[] = [];
  while (head.length < DETECT_LINES) {
    const r = await lines.next();
    if (r.done === true) break;
    head.push(r.value);
  }
  const format = o.format ?? detectFormat(head);
  const timer = new LineTimer({
    format,
    ...(o.utcOffsetMin === undefined ? {} : { utcOffsetMin: o.utcOffsetMin }),
    ...(o.start === undefined ? {} : { start: o.start }),
    rolloverMs: rolloverMs(o.deviceType),
    deviceTimeMs: (text) => {
      const p = parser.parse(text);
      return p.kind === "event" ? p.event.deviceTimeMs : undefined;
    },
  });

  let storageError: unknown = null;
  const gate = new ClockGate(Date.now, { hold: false });
  // Filled in once the anchor is known (a detector log's header comes before its first line).
  const origin: v2.ImportOrigin = { format, fileSha256: o.fileSha256, anchor: timer.anchorUsed };
  const pipeline = new Pipeline({
    store: o.store,
    reporter: o.reporter,
    aggregator: new MinuteAggregator({ deviceType: o.deviceType }),
    streamId: o.streamId,
    deviceType: o.deviceType,
    agentVersion: o.agentVersion,
    gate,
    now: Date.now,
    restarts: 0,
    importOrigin: origin,
    onStorageError: (error) => {
      storageError = error;
    },
  });
  const classifier = new LineClassifier({
    deviceId: o.deviceId,
    parser,
    deviceType: o.deviceType,
    newSessionId: importSessionIds(o.fileSha256),
    provenance: () => gate.provenance(),
    synthetic: false,
    gapMs: o.gapMs,
  });

  let dataLines = 0;
  let parsedLines = 0;
  let untimedLines = 0;
  let firstTs: number | null = null;
  let lastTs: number | null = null;
  const take = (raw: string): void => {
    if (raw.length > MAX_LINE_CHARS) {
      dataLines += 1;
      untimedLines += 1;
      return;
    }
    const t = timer.next(raw);
    if (t.kind === "skip") return;
    dataLines += 1;
    if (t.kind === "untimed") {
      untimedLines += 1;
      return;
    }
    origin.anchor = timer.anchorUsed;
    if (parser.parse(t.text).kind === "event") parsedLines += 1;
    if (lastTs !== null && t.hostTs < lastTs) {
      // The file's time went back: end the session; the next line opens a new one.
      pipeline.push(classifier.end("clockStep", lastTs));
    }
    firstTs ??= t.hostTs;
    lastTs = t.hostTs;
    pipeline.push(
      classifier.classify({
        text: t.text,
        byteLength: Buffer.byteLength(t.text, "utf8"),
        hostTs: t.hostTs,
        monotonicNs: (BigInt(t.hostTs) * 1_000_000n).toString(),
        flags: 0,
      }),
    );
    if (storageError !== null) throw storageError;
  };
  for (const raw of head) take(raw);
  let read = 0;
  for (let r = await lines.next(); r.done !== true; r = await lines.next()) {
    take(r.value);
    if (++read % 50_000 === 0 && (await o.roomLeft?.()) === false) {
      throw new ImportError("the disk is almost full: free some space and run the import again");
    }
  }
  if (lastTs !== null) pipeline.push(classifier.end("stop", lastTs));
  await pipeline.stop();
  if (storageError !== null) throw storageError;

  const sessions = o.store.listSessions(o.streamId, 100_000);
  const minutes =
    firstTs === null || lastTs === null
      ? []
      : o.store.minutesInRange(o.streamId, firstTs - 60_000, lastTs + 60_000);
  const hours = new Set(minutes.map((m) => hourStartOf(m.ts))).size;
  return {
    format,
    anchor: timer.anchorUsed,
    dataLines,
    parsedLines,
    untimedLines,
    firstTs,
    lastTs,
    sessions: sessions.length,
    minutes: minutes.length,
    discardedPartialMinutes: sessions.reduce(
      (sum, s) => sum + s.counters.discardedPartialMinutes,
      0,
    ),
    hours,
    firestoreWrites: 1 + 3 * sessions.length + hours,
  };
}

/** Why a staged file must not be uploaded, or null. */
export function refusal(r: StageReport): string | null {
  if (r.dataLines === 0) return "it holds no detector data";
  const share = r.parsedLines / r.dataLines;
  if (share < MIN_PARSED_SHARE) {
    return `only ${(share * 100).toFixed(1)} % of the lines parse with this device type (at least 80 % needed): check --format and the agent's device type`;
  }
  if (r.minutes === 0) return "the file holds no complete minute";
  if (r.firestoreWrites > MAX_FIRESTORE_WRITES) {
    return `uploading it costs about ${String(r.firestoreWrites)} Firestore writes, over the ${String(MAX_FIRESTORE_WRITES)} allowed per day: ${r.format === "v5-export" ? "import it in parts with --from and --until" : "split the file"}`;
  }
  return null;
}

export function describeStage(r: StageReport): string[] {
  const iso = (ts: number | null): string => (ts === null ? "-" : new Date(ts).toISOString());
  return [
    `format: ${r.format} (times from: ${r.anchor})`,
    `lines: ${String(r.dataLines)} detector lines, ${String(r.parsedLines)} parsed, ${String(r.untimedLines)} without a knowable time`,
    `span: ${iso(r.firstTs)} → ${iso(r.lastTs)}`,
    `sessions: ${String(r.sessions)}; complete minutes: ${String(r.minutes)}; partial minutes discarded: ${String(r.discardedPartialMinutes)}`,
    `upload cost: about ${String(r.firestoreWrites)} Firestore writes (${String(r.hours)} hour summaries); minutes go to the Realtime Database`,
  ];
}

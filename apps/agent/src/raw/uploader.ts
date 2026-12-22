/**
 * Complete recordings (spec 0108): copies the raw lines of a stream to the cloud in compressed
 * pieces when whoever records chose it. The local raw layer is the queue: a cursor says how far the
 * copy got, so nothing is held in memory, a restart loses nothing, and per-minute rows never wait.
 */
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import type { Agent } from "../agent.js";
import type { Reporter } from "../reporter.js";
import type { LocalStore, StoredRawLine } from "../store/types.js";

const gzipAsync = promisify(gzip);
const MODE_POLL_MS = 10 * 60_000;
/** A closed window waits this long, so lines still being written are in. */
const SETTLE_MS = 60_000;
const RETRY_FULL_MS = 60 * 60_000;
const RETRY_ERROR_MS = 5 * 60_000;

export interface RawUploadStatus {
  mode: v2.RecordingMode;
  state: "off" | "ok" | "space-full" | "retrying";
  uploadedPieces: number;
  uploadedBytes: number;
  lastUploadAt: number | null;
}

export interface RawUploaderDeps {
  store: Pick<LocalStore, "rawLinesAfter" | "getSession" | "getMeta" | "setMeta">;
  /** `putRawPiece` goes to MuonHub or to the person's own project (spec 0109). */
  provider: Pick<dp.DataProviderV2, "getStream" | "putRawPiece">;
  reporter: Pick<Reporter, "report" | "raise" | "clear">;
  isSignedIn: () => boolean;
  streamId: string;
  now?: () => number;
}

/** What is being copied: lines from `since` until `until` (null while the choice stands). */
interface Range {
  since: number;
  until: number | null;
}

/** Lines of one piece: the same session and the same 6-hour window, at most the line limit. */
export function firstPiece(
  rows: readonly StoredRawLine[],
  maxLines: number = v2.RAW_PIECE_MAX_LINES,
): { lines: StoredRawLine[]; closed: boolean } {
  const first = rows[0];
  if (first === undefined) return { lines: [], closed: false };
  const windowOf = (ts: number): number => Math.floor(ts / v2.RAW_PIECE_WINDOW_MS);
  let n = 0;
  while (
    n < rows.length &&
    n < maxLines &&
    rows[n]?.sessionId === first.sessionId &&
    windowOf(rows[n]?.hostTs ?? 0) === windowOf(first.hostTs)
  )
    n += 1;
  return { lines: rows.slice(0, n), closed: n < rows.length || n === maxLines };
}

export async function buildPiece(
  streamId: string,
  lines: readonly StoredRawLine[],
  now: number,
): Promise<dp.RawPieceUpload> {
  const first = lines[0];
  if (first === undefined || first.sessionId === null) throw new Error("no lines");
  const text = v2.encodeRawLines(
    lines.map((l) => ({
      ts: l.hostTs,
      text: l.text,
      ...(l.rawBytes === undefined ? {} : { bytes: l.rawBytes }),
    })),
  );
  const data = new Uint8Array(await gzipAsync(text, { level: 9 }));
  const toTs = lines.reduce((max, l) => Math.max(max, l.hostTs), first.hostTs);
  const minutes = new Set<number>();
  for (const l of lines) {
    const start = Math.floor(l.hostTs / 60_000) * 60_000;
    if (start >= first.hostTs && start + 60_000 <= toTs) minutes.add(start);
  }
  return {
    data,
    piece: {
      schemaVersion: 2,
      id: `${String(first.hostTs).padStart(13, "0")}-${first.sessionId}`,
      streamId,
      sessionId: first.sessionId,
      fromTs: first.hostTs,
      toTs,
      lines: lines.length,
      minutes: minutes.size,
      bytes: data.length,
      sha256: createHash("sha256").update(text).digest("hex"),
      createdAt: now,
    },
  };
}

export class RawUploader {
  private readonly now: () => number;
  private range: Range | null;
  private modeReadAt = -Infinity;
  private retryAt = 0;
  private running: Promise<void> | null = null;
  private readonly s: RawUploadStatus;

  constructor(private readonly d: RawUploaderDeps) {
    this.now = d.now ?? Date.now;
    const saved = d.store.getMeta(this.key("range"));
    this.range = saved === null ? null : (JSON.parse(saved) as Range);
    this.s = {
      mode: this.range !== null && this.range.until === null ? "complete" : "simplified",
      state: this.range === null ? "off" : "ok",
      uploadedPieces: 0,
      uploadedBytes: 0,
      lastUploadAt: null,
    };
  }

  status(): RawUploadStatus {
    return { ...this.s };
  }

  /** One pass: reads the choice when due, then uploads every piece that is ready. Never throws. */
  tick(): Promise<void> {
    this.running ??= this.pass().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private key(name: string): string {
    return `raw-cloud-${name}:${this.d.streamId}`;
  }

  private async pass(): Promise<void> {
    const { reporter } = this.d;
    if (!this.d.isSignedIn() || this.now() < this.retryAt) return;
    try {
      if (this.now() - this.modeReadAt >= MODE_POLL_MS) await this.readMode();
      while (this.range !== null && (await this.uploadNext(this.range)));
    } catch (error) {
      this.s.state = "retrying";
      this.retryAt = this.now() + RETRY_ERROR_MS;
      reporter.report("warn", "raw-upload", "complete recording not uploaded yet", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private setRange(range: Range | null): void {
    this.range = range;
    this.d.store.setMeta(this.key("range"), JSON.stringify(range));
  }

  private async readMode(): Promise<void> {
    const stream = await this.d.provider.getStream(this.d.streamId);
    this.modeReadAt = this.now();
    if (stream?.recording === "complete") {
      const since = stream.recordingSince ?? this.now();
      // An earlier range still waiting for room goes first; this one opens when it is finished.
      if (this.range === null) this.setRange({ since, until: null });
      this.s.mode = "complete";
      if (this.s.state === "off") this.s.state = "ok";
      return;
    }
    this.s.mode = "simplified";
    // What was recorded while the choice was "complete" is still copied.
    if (this.range !== null && this.range.until === null)
      this.setRange({ ...this.range, until: this.now() });
  }

  /** Uploads the next piece; false when none is ready (or there is no room). */
  private async uploadNext(range: Range): Promise<boolean> {
    const { store, reporter } = this.d;
    const cursor = Number(store.getMeta(this.key("cursor")) ?? "0");
    const rows = store.rawLinesAfter(cursor, range.since, v2.RAW_PIECE_MAX_LINES + 1);
    const wanted =
      range.until === null ? rows : rows.filter((r) => r.hostTs < (range.until ?? Infinity));
    const cut = firstPiece(wanted);
    let lines = cut.lines;
    const first = lines[0];
    if (first === undefined) {
      if (range.until !== null) {
        this.setRange(null);
        this.s.state = "off";
        reporter.clear("cloud-space-full");
      }
      return false;
    }
    const windowEnd =
      (Math.floor(first.hostTs / v2.RAW_PIECE_WINDOW_MS) + 1) * v2.RAW_PIECE_WINDOW_MS;
    const ready =
      cut.closed ||
      range.until !== null ||
      this.now() >= windowEnd + SETTLE_MS ||
      (store.getSession(first.sessionId ?? "")?.endedAt ?? null) !== null;
    if (!ready) return false;

    let upload = await buildPiece(this.d.streamId, lines, this.now());
    while (upload.piece.bytes > v2.RAW_PIECE_MAX_BYTES) {
      lines = lines.slice(0, Math.floor(lines.length / 2));
      upload = await buildPiece(this.d.streamId, lines, this.now());
    }
    let result: dp.RawPieceResult | "conflict";
    try {
      result = await this.d.provider.putRawPiece(upload);
    } catch (error) {
      if (!(error instanceof dp.DataProviderError) || error.code !== "conflict") throw error;
      result = "conflict";
      reporter.report("error", "raw-upload-conflict", "a stored piece differs; kept locally only", {
        piece: upload.piece.id,
      });
    }
    if (result === "person-full" || result === "total-full") {
      this.s.state = "space-full";
      this.retryAt = this.now() + RETRY_FULL_MS;
      reporter.raise(
        "cloud-space-full",
        result === "person-full"
          ? "your cloud space is full: minutes keep uploading and the complete recording stays on this computer"
          : "MuonHub has no room for complete recordings now: minutes keep uploading and the complete recording stays on this computer",
      );
      return false;
    }
    reporter.clear("cloud-space-full");
    this.s.state = "ok";
    store.setMeta(this.key("cursor"), String(lines[lines.length - 1]?.id ?? cursor));
    if (result === "stored") {
      this.s.uploadedPieces += 1;
      this.s.uploadedBytes += upload.piece.bytes;
      this.s.lastUploadAt = this.now();
    }
    return true;
  }
}

export function attachRawUpload(
  agent: Pick<Agent, "store" | "auth" | "reporter" | "registerStatus" | "finished">,
  o: { streamId: string; provider: RawUploaderDeps["provider"]; intervalMs?: number },
): RawUploader {
  const uploader = new RawUploader({
    store: agent.store,
    provider: o.provider,
    reporter: agent.reporter,
    isSignedIn: () => agent.auth?.isSignedIn() ?? false,
    streamId: o.streamId,
  });
  agent.registerStatus("rawUpload", () => uploader.status());
  const timer = setInterval(() => void uploader.tick(), o.intervalMs ?? 60_000);
  timer.unref();
  void agent.finished.then(() => clearInterval(timer));
  return uploader;
}

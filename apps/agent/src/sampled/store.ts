/**
 * The sampled stream's local store (spec 0097 FR11), a SQLite database of its own (`sampled.db`):
 *
 *  - `sample_blocks`: raw samples, immutable (UPDATE is refused by a trigger; rows leave only
 *    through the declared retention, `pruneSamples`). Never uploaded (ADR-005).
 *  - `sampled_sessions`, `sampled_minutes`, `seismic_events`, `sampled_gaps`, `sampled_discards`:
 *    what was derived, and why minutes are missing.
 *  - `sampled_outbox`: the durable upload queue; a minute or event and its outbox item are written
 *    in one transaction (the caller wraps them in `transaction`).
 */
import type { v2 } from "@muonhub/shared";
import type { SqlDriver } from "../store/sqlite.js";

export type SampledOutboxKind =
  "session-start" | "sampled-minute" | "seismic-event" | "session-end";
export const SAMPLED_OUTBOX_KINDS: readonly SampledOutboxKind[] = [
  "session-start",
  "sampled-minute",
  "seismic-event",
  "session-end",
];

export interface SampledOutboxItem {
  id: number;
  streamId: string;
  kind: SampledOutboxKind;
  key: string;
  sessionId: string;
  payload: string;
  state: "pending" | "uploaded" | "parked";
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
}

export interface SampleBlockRow {
  sessionId: string;
  startTs: number;
  endTs: number;
  channels: number;
  /** Corrected times (ms) of each frame. */
  times: Float64Array;
  /** Values, frame-major: frame i, channel c at i·channels + c. */
  values: Float64Array;
}

export interface SampledCounters {
  frames: number;
  malformedLines: number;
  completeMinutes: number;
  discardedMinutes: number;
  gaps: number;
  events: number;
}

export interface SampledSessionRow {
  id: string;
  streamId: string;
  startedAt: number;
  endedAt: number | null;
  endReason: v2.EndReason | null;
  deviceTypeId: string;
  deviceTypeVersion: number;
  rateHz: number;
  synthetic: boolean;
  timeProvenance: v2.TimeProvenance;
  counters: SampledCounters;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sample_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  start_ts REAL NOT NULL,
  end_ts REAL NOT NULL,
  channels INTEGER NOT NULL,
  n INTEGER NOT NULL,
  times BLOB NOT NULL,
  vals BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS sample_blocks_time ON sample_blocks(session_id, start_ts);
CREATE INDEX IF NOT EXISTS sample_blocks_end ON sample_blocks(end_ts);
CREATE TRIGGER IF NOT EXISTS sample_blocks_immutable BEFORE UPDATE ON sample_blocks
BEGIN SELECT RAISE(ABORT, 'raw samples are immutable'); END;
CREATE TABLE IF NOT EXISTS sampled_sessions (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  started_at REAL NOT NULL,
  ended_at REAL,
  end_reason TEXT,
  device_type_id TEXT NOT NULL,
  device_type_version INTEGER NOT NULL,
  rate_hz REAL NOT NULL,
  synthetic INTEGER NOT NULL,
  time_provenance TEXT NOT NULL,
  counters TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sampled_minutes (
  stream_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  record TEXT NOT NULL,
  PRIMARY KEY (stream_id, ts)
);
CREATE TABLE IF NOT EXISTS seismic_events (
  stream_id TEXT NOT NULL,
  key TEXT NOT NULL,
  session_id TEXT NOT NULL,
  record TEXT NOT NULL,
  PRIMARY KEY (stream_id, key)
);
CREATE TABLE IF NOT EXISTS sampled_gaps (
  session_id TEXT NOT NULL,
  from_ts REAL NOT NULL,
  to_ts REAL NOT NULL,
  cause TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sampled_discards (
  session_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  reason TEXT NOT NULL,
  samples INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sampled_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  session_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at REAL NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at REAL NOT NULL,
  UNIQUE (stream_id, kind, key)
);
CREATE INDEX IF NOT EXISTS sampled_outbox_pending ON sampled_outbox(kind, state, next_attempt_at, id);
`;

const f64 = (b: unknown): Float64Array => {
  const u = b as Uint8Array;
  const copy = new Uint8Array(u.byteLength);
  copy.set(u);
  return new Float64Array(copy.buffer);
};
const asBytes = (a: Float64Array): Uint8Array =>
  new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

function sessionFrom(r: Record<string, unknown>): SampledSessionRow {
  return {
    id: String(r["id"]),
    streamId: String(r["stream_id"]),
    startedAt: Number(r["started_at"]),
    endedAt: r["ended_at"] === null ? null : Number(r["ended_at"]),
    endReason: r["end_reason"] === null ? null : (String(r["end_reason"]) as v2.EndReason),
    deviceTypeId: String(r["device_type_id"]),
    deviceTypeVersion: Number(r["device_type_version"]),
    rateHz: Number(r["rate_hz"]),
    synthetic: Number(r["synthetic"]) === 1,
    timeProvenance: JSON.parse(String(r["time_provenance"])) as v2.TimeProvenance,
    counters: JSON.parse(String(r["counters"])) as SampledCounters,
  };
}

export class SampledStore {
  constructor(
    private readonly db: SqlDriver,
    private readonly now: () => number = Date.now,
  ) {
    db.exec(SCHEMA);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  appendBlock(b: SampleBlockRow): void {
    this.db.run(
      "INSERT INTO sample_blocks (session_id, start_ts, end_ts, channels, n, times, vals) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        b.sessionId,
        b.startTs,
        b.endTs,
        b.channels,
        b.times.length,
        asBytes(b.times),
        asBytes(b.values),
      ],
    );
  }

  /** Blocks of a session overlapping `[fromTs, toTs)`, oldest first (recomputation, export). */
  blocks(sessionId: string, fromTs = -1e300, toTs = 1e300): SampleBlockRow[] {
    return this.db
      .all(
        "SELECT * FROM sample_blocks WHERE session_id = ? AND end_ts >= ? AND start_ts < ? ORDER BY start_ts, id",
        [sessionId, fromTs, toTs],
      )
      .map((r) => ({
        sessionId: String(r["session_id"]),
        startTs: Number(r["start_ts"]),
        endTs: Number(r["end_ts"]),
        channels: Number(r["channels"]),
        times: f64(r["times"]),
        values: f64(r["vals"]),
      }));
  }

  sampleCount(): number {
    return Number(this.db.get("SELECT COALESCE(SUM(n), 0) AS c FROM sample_blocks")?.["c"] ?? 0);
  }

  /** Declared retention: deletes raw blocks that ended before `cutoffTs`; returns how many. */
  pruneSamples(cutoffTs: number): number {
    return this.db.run("DELETE FROM sample_blocks WHERE end_ts < ?", [cutoffTs]).changes;
  }

  upsertSession(s: SampledSessionRow): void {
    this.db.run(
      `INSERT INTO sampled_sessions (id, stream_id, started_at, ended_at, end_reason, device_type_id, device_type_version, rate_hz, synthetic, time_provenance, counters)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET ended_at = excluded.ended_at, end_reason = excluded.end_reason, counters = excluded.counters`,
      [
        s.id,
        s.streamId,
        s.startedAt,
        s.endedAt,
        s.endReason,
        s.deviceTypeId,
        s.deviceTypeVersion,
        s.rateHz,
        s.synthetic ? 1 : 0,
        JSON.stringify(s.timeProvenance),
        JSON.stringify(s.counters),
      ],
    );
  }

  getSession(id: string): SampledSessionRow | null {
    const r = this.db.get("SELECT * FROM sampled_sessions WHERE id = ?", [id]);
    return r === undefined ? null : sessionFrom(r);
  }

  openSessions(): SampledSessionRow[] {
    return this.db.all("SELECT * FROM sampled_sessions WHERE ended_at IS NULL").map(sessionFrom);
  }

  /**
   * The minutes in which a session's stored blocks begin or end, and its last sample. A block holds
   * about a second: only one that spans a gap crosses whole minutes, and those had no samples.
   */
  sampledSpan(sessionId: string): { minutes: number[]; lastTs: number | null } {
    const minutes = this.db
      .all(
        `SELECT DISTINCT CAST(start_ts / 60000 AS INTEGER) AS m FROM sample_blocks WHERE session_id = ?
         UNION SELECT DISTINCT CAST(end_ts / 60000 AS INTEGER) FROM sample_blocks WHERE session_id = ?`,
        [sessionId, sessionId],
      )
      .map((r) => Number(r["m"]) * 60_000);
    const last = this.db.get("SELECT MAX(end_ts) AS t FROM sample_blocks WHERE session_id = ?", [
      sessionId,
    ])?.["t"];
    return { minutes, lastTs: last === null || last === undefined ? null : Number(last) };
  }

  /** Times of the complete minutes of a session, without reading their records. */
  minuteTimes(streamId: string, sessionId: string): number[] {
    return this.db
      .all("SELECT ts FROM sampled_minutes WHERE stream_id = ? AND session_id = ?", [
        streamId,
        sessionId,
      ])
      .map((r) => Number(r["ts"]));
  }

  /** A minute and its outbox item; "duplicate" when the minute exists (never replaced). */
  commitMinute(streamId: string, record: v2.SampledMinuteRecord): "stored" | "duplicate" {
    const payload = JSON.stringify(record);
    const r = this.db.run(
      "INSERT OR IGNORE INTO sampled_minutes (stream_id, ts, session_id, record) VALUES (?, ?, ?, ?)",
      [streamId, record.ts, record.sessionId, payload],
    );
    if (r.changes === 0) return "duplicate";
    this.enqueue(streamId, "sampled-minute", String(record.ts), record.sessionId, payload);
    return "stored";
  }

  commitEvent(streamId: string, key: string, event: v2.SeismicEvent): "stored" | "duplicate" {
    const payload = JSON.stringify(event);
    const r = this.db.run(
      "INSERT OR IGNORE INTO seismic_events (stream_id, key, session_id, record) VALUES (?, ?, ?, ?)",
      [streamId, key, event.sessionId, payload],
    );
    if (r.changes === 0) return "duplicate";
    this.enqueue(streamId, "seismic-event", key, event.sessionId, payload);
    return "stored";
  }

  minutes(streamId: string, fromTs = 0, toTs = 1e15): v2.SampledMinuteRecord[] {
    return this.db
      .all(
        "SELECT record FROM sampled_minutes WHERE stream_id = ? AND ts >= ? AND ts < ? ORDER BY ts",
        [streamId, fromTs, toTs],
      )
      .map((r) => JSON.parse(String(r["record"])) as v2.SampledMinuteRecord);
  }

  events(streamId: string): v2.SeismicEvent[] {
    return this.db
      .all("SELECT record FROM seismic_events WHERE stream_id = ? ORDER BY key", [streamId])
      .map((r) => JSON.parse(String(r["record"])) as v2.SeismicEvent);
  }

  recordGap(sessionId: string, fromTs: number, toTs: number, cause: string): void {
    this.db.run(
      "INSERT INTO sampled_gaps (session_id, from_ts, to_ts, cause) VALUES (?, ?, ?, ?)",
      [sessionId, fromTs, toTs, cause],
    );
  }

  gaps(sessionId: string): { fromTs: number; toTs: number; cause: string }[] {
    return this.db
      .all("SELECT * FROM sampled_gaps WHERE session_id = ? ORDER BY from_ts", [sessionId])
      .map((r) => ({
        fromTs: Number(r["from_ts"]),
        toTs: Number(r["to_ts"]),
        cause: String(r["cause"]),
      }));
  }

  recordDiscard(sessionId: string, ts: number, reason: string, samples: number): void {
    this.db.run(
      "INSERT INTO sampled_discards (session_id, ts, reason, samples) VALUES (?, ?, ?, ?)",
      [sessionId, ts, reason, samples],
    );
  }

  discards(sessionId: string): { ts: number; reason: string; samples: number }[] {
    return this.db
      .all("SELECT * FROM sampled_discards WHERE session_id = ? ORDER BY ts", [sessionId])
      .map((r) => ({
        ts: Number(r["ts"]),
        reason: String(r["reason"]),
        samples: Number(r["samples"]),
      }));
  }

  /** Re-enqueueing an existing key is a no-op (returns false). */
  enqueue(
    streamId: string,
    kind: SampledOutboxKind,
    key: string,
    sessionId: string,
    payload: string,
  ): boolean {
    return (
      this.db.run(
        "INSERT OR IGNORE INTO sampled_outbox (stream_id, kind, key, session_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [streamId, kind, key, sessionId, payload, this.now()],
      ).changes > 0
    );
  }

  /** Pending items of one stream: what was recorded for another waits until it is bound again. */
  pending(
    streamId: string,
    kind: SampledOutboxKind,
    now: number,
    limit: number,
  ): SampledOutboxItem[] {
    return this.db
      .all(
        "SELECT * FROM sampled_outbox WHERE stream_id = ? AND kind = ? AND state = 'pending' AND next_attempt_at <= ? ORDER BY id LIMIT ?",
        [streamId, kind, now, limit],
      )
      .map((r) => ({
        id: Number(r["id"]),
        streamId: String(r["stream_id"]),
        kind: String(r["kind"]) as SampledOutboxKind,
        key: String(r["key"]),
        sessionId: String(r["session_id"]),
        payload: String(r["payload"]),
        state: String(r["state"]) as SampledOutboxItem["state"],
        attempts: Number(r["attempts"]),
        nextAttemptAt: Number(r["next_attempt_at"]),
        lastError: r["last_error"] === null ? null : String(r["last_error"]),
      }));
  }

  /** Pending items of a kind for a session, regardless of backoff. */
  hasPending(kind: SampledOutboxKind, sessionId: string): boolean {
    return (
      this.db.get(
        "SELECT 1 AS x FROM sampled_outbox WHERE kind = ? AND session_id = ? AND state = 'pending' LIMIT 1",
        [kind, sessionId],
      ) !== undefined
    );
  }

  /** Items that wait to be sent, of this stream and of any other that recorded on this machine. */
  pendingByStream(streamId: string): { own: number; others: number } {
    const count = (op: "=" | "<>"): number =>
      Number(
        this.db.get(
          `SELECT COUNT(*) AS c FROM sampled_outbox WHERE state = 'pending' AND stream_id ${op} ?`,
          [streamId],
        )?.["c"] ?? 0,
      );
    return { own: count("="), others: count("<>") };
  }

  markUploaded(ids: readonly number[]): void {
    for (const id of ids) {
      this.db.run("UPDATE sampled_outbox SET state = 'uploaded' WHERE id = ?", [id]);
    }
  }

  markRetry(ids: readonly number[], error: string, nextAttemptAt: number): void {
    for (const id of ids) {
      this.db.run(
        "UPDATE sampled_outbox SET attempts = attempts + 1, last_error = ?, next_attempt_at = ? WHERE id = ?",
        [error, nextAttemptAt, id],
      );
    }
  }

  park(id: number, reason: string): void {
    this.db.run("UPDATE sampled_outbox SET state = 'parked', last_error = ? WHERE id = ?", [
      reason,
      id,
    ]);
  }

  outboxCounts(): Record<"pending" | "uploaded" | "parked", number> {
    const out = { pending: 0, uploaded: 0, parked: 0 };
    for (const r of this.db.all("SELECT state, COUNT(*) AS c FROM sampled_outbox GROUP BY state")) {
      out[String(r["state"]) as keyof typeof out] = Number(r["c"]);
    }
    return out;
  }

  close(): void {
    this.db.close();
  }
}

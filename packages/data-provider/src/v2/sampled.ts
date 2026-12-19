/**
 * Sampled-stream data (spec 0097 FR12): per-minute features and the event catalogue of a sampled
 * stream (the seismic sensor). Raw samples never reach the cloud. Both are write-once in the
 * Realtime Database, like event-stream minutes:
 *
 *   sampledMinutes/{streamId}/{13-digit minute ts}   → SampledMinuteRecord
 *   seismicEvents/{streamId}/{13-digit onset}c{channel} → SeismicEvent
 *
 * One implementation for both providers over a small key-value I/O; validation with zod at the
 * boundary; stored entries that fail validation are quarantined, never dropped silently.
 */
import { v2 } from "@muonhub/shared";
import { DataProviderError } from "./errors.js";
import type { WriteMinutesResult } from "./interface.js";
import { writeMinutesChunked } from "./minute-writer.js";
import { planMinuteRange, type MinuteRangeQuery } from "./pagination.js";
import { parseEntries, type Page } from "./quarantine.js";

export const SAMPLED_MINUTES_PATH = "sampledMinutes";
export const SEISMIC_EVENTS_PATH = "seismicEvents";

export interface SampledApi {
  /** Write-once; existing keys are reported (with their session) and never overwritten. */
  writeSampledMinutes(
    streamId: string,
    records: readonly v2.SampledMinuteRecord[],
  ): Promise<WriteMinutesResult>;
  /** Range read, `fromTs` inclusive, `toTs` exclusive, oldest first, cursor-paginated. */
  readSampledMinutes(
    streamId: string,
    query: MinuteRangeQuery,
  ): Promise<Page<v2.SampledMinuteRecord>>;
  /** Write-once; `alreadyExisted` carries the onset times of events already stored. */
  writeSeismicEvents(
    streamId: string,
    events: readonly v2.SeismicEvent[],
  ): Promise<WriteMinutesResult>;
  /** Events whose onset lies in `[fromTs, toTs)`, oldest first, cursor-paginated. */
  readSeismicEvents(streamId: string, query: MinuteRangeQuery): Promise<Page<v2.SeismicEvent>>;
}

/** The provider-specific operations (each already guarded with its deadline). */
export interface SampledIo {
  /** Keys in `[firstKey, lastKey]` under `path` with the session id stored at each (or null). */
  readExisting(
    path: string,
    firstKey: string,
    lastKey: string,
  ): Promise<Map<string, string | null>>;
  /** Writes entries that do not exist yet (the rules deny an overwrite). */
  writeEntries(path: string, entries: Readonly<Record<string, unknown>>): Promise<void>;
  /** Up to `limit` entries with `startKey <(=) key < endKey`, sorted by key. */
  readRange(
    path: string,
    startKey: string,
    startExclusive: boolean,
    endKey: string,
    limit: number,
  ): Promise<(readonly [string, unknown])[]>;
  /** Wraps an operation (auth check, deadline, error mapping). */
  guard<T>(operation: () => Promise<T>): Promise<T>;
}

const STREAM = /^[A-Za-z0-9]{20,64}$/;
const EVENT_CURSOR = /^\d{13}c\d{1,2}$/;

function checkStream(streamId: string): void {
  if (!STREAM.test(streamId)) {
    throw new DataProviderError("invalid-argument", { message: "Invalid stream id." });
  }
}

function invalid(message: string): DataProviderError {
  return new DataProviderError("invalid-argument", { message });
}

function sessionOf(value: unknown): string | null {
  const s = (value as { sessionId?: unknown } | null)?.sessionId;
  return typeof s === "string" ? s : null;
}

/** Firebase stores arrays as objects with numeric keys when sparse: restore the array form. */
function normalizeChannels(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const v = value as Record<string, unknown>;
  const ch = v["channels"];
  if (ch !== null && typeof ch === "object" && !Array.isArray(ch)) {
    return { ...v, channels: Object.values(ch as Record<string, unknown>) };
  }
  return value;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createSampledApi(io: SampledIo): SampledApi {
  async function writeOnce(
    path: string,
    prepared: { ts: number; key: string; value: unknown }[],
  ): Promise<WriteMinutesResult> {
    if (new Set(prepared.map((p) => p.key)).size !== prepared.length) {
      throw invalid("Two records share the same key.");
    }
    if (prepared.length === 0) return { written: 0, alreadyExisted: [], existing: [] };
    return writeMinutesChunked(prepared, {
      readExisting: (firstKey, lastKey) => io.readExisting(path, firstKey, lastKey),
      writeChunk: (entries) =>
        io.writeEntries(path, Object.fromEntries(entries.map((e) => [e.key, e.value]))),
    });
  }

  return {
    writeSampledMinutes: (streamId, records) =>
      io.guard(async () => {
        checkStream(streamId);
        const prepared = records.map((r) => {
          const parsed = v2.SampledMinuteRecordSchema.safeParse(r);
          if (!parsed.success) throw invalid(`Invalid sampled minute: ${parsed.error.message}`);
          return { ts: r.ts, key: v2.sampledMinuteKey(r.ts), value: stripUndefined(parsed.data) };
        });
        const result = await writeOnce(`${SAMPLED_MINUTES_PATH}/${streamId}`, prepared);
        return result;
      }),

    readSampledMinutes: (streamId, query) =>
      io.guard(async () => {
        checkStream(streamId);
        const plan = planMinuteRange(query);
        const entries = await io.readRange(
          `${SAMPLED_MINUTES_PATH}/${streamId}`,
          plan.startKey,
          plan.startExclusive,
          plan.endKey,
          plan.fetchLimit,
        );
        const taken = entries.slice(0, plan.limit);
        const parsed = parseEntries(taken, (key, value) => {
          const r = v2.SampledMinuteRecordSchema.parse(normalizeChannels(value));
          if (v2.sampledMinuteKey(r.ts) !== key) throw new Error("key does not match ts");
          return r;
        });
        const last = taken[taken.length - 1];
        return {
          ...parsed,
          nextCursor: entries.length > plan.limit && last !== undefined ? last[0] : null,
        };
      }),

    writeSeismicEvents: (streamId, events) =>
      io.guard(async () => {
        checkStream(streamId);
        const prepared = events.map((e) => {
          const parsed = v2.SeismicEventSchema.safeParse(e);
          if (!parsed.success) throw invalid(`Invalid seismic event: ${parsed.error.message}`);
          return { ts: e.onsetTs, key: v2.seismicEventKey(e), value: stripUndefined(parsed.data) };
        });
        return writeOnce(`${SEISMIC_EVENTS_PATH}/${streamId}`, prepared);
      }),

    readSeismicEvents: (streamId, query) =>
      io.guard(async () => {
        checkStream(streamId);
        const cursor = query.cursor ?? null;
        if (cursor !== null && !EVENT_CURSOR.test(cursor))
          throw invalid("Invalid pagination cursor.");
        // Plan on the minute range (validates times and the page size); keys extend minute keys.
        const plan = planMinuteRange({ ...query, cursor: null });
        const startKey = cursor ?? plan.startKey;
        const entries = await io.readRange(
          `${SEISMIC_EVENTS_PATH}/${streamId}`,
          startKey,
          cursor !== null,
          plan.endKey,
          plan.fetchLimit,
        );
        const taken = entries.slice(0, plan.limit);
        const parsed = parseEntries(taken, (key, value) => {
          const e = v2.SeismicEventSchema.parse(value);
          if (v2.seismicEventKey(e) !== key) throw new Error("key does not match the event");
          return e;
        });
        const last = taken[taken.length - 1];
        return {
          ...parsed,
          nextCursor: entries.length > plan.limit && last !== undefined ? last[0] : null,
        };
      }),
  };
}

/** Exposed for the providers' `readExisting` implementations. */
export { sessionOf as sampledSessionOf };

/**
 * Uploader of the sampled stream's outbox (spec 0097 FR11). Same outcomes as the event outbox
 * (spec 0087 FR12), kept separate so a new kind can never fall into another kind's writer:
 *
 *  - transient (`unavailable`, `rate-limited`, `outcome-unknown`, `unauthenticated`, `internal`)
 *    → retried with exponential backoff (max 5 min); write-once keys make a replay harmless;
 *  - a stored minute/event of the same session → our own earlier write: uploaded;
 *  - a denial while the account's session is not known to be good → nothing is parked, all waits;
 *  - anything else (denied, invalid, a different session at the key) → parked with its reason,
 *    counted, never retried blindly, never dropped. An unreadable record never holds its batch.
 *
 * Order: session start, then minutes and events, then the session end once nothing of the session
 * is pending.
 */
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import {
  SAMPLED_OUTBOX_KINDS,
  type SampledOutboxItem,
  type SampledOutboxKind,
  type SampledStore,
} from "./store.js";

const BATCH = 50;
const BACKOFF_MAX_MS = 5 * 60_000;
const TRANSIENT = new Set<dp.DataErrorCode>([
  "unavailable",
  "rate-limited",
  "outcome-unknown",
  "unauthenticated",
  "internal",
]);

export interface SampledFlushResult {
  uploaded: number;
  retried: number;
  parked: number;
}

type Provider = Pick<
  dp.DataProviderV2,
  "startSession" | "endSession" | "writeSampledMinutes" | "writeSeismicEvents"
>;

export class SampledUploader {
  private readonly now: () => number;
  /** Items set aside before sending: a failure of their batch does not touch them again. */
  private readonly unreadable = new Set<number>();

  constructor(
    private readonly o: {
      store: SampledStore;
      provider: Provider;
      streamId: string;
      now?: () => number;
      /** Is the account's session good? Without it every denial is final. */
      session?: () => Promise<"valid" | "invalid" | "unknown">;
    },
  ) {
    this.now = o.now ?? Date.now;
  }

  async flushOnce(): Promise<SampledFlushResult> {
    const result: SampledFlushResult = { uploaded: 0, retried: 0, parked: 0 };
    if (this.o.store.pendingByStream(this.o.streamId).own === 0 || !(await this.sessionGood()))
      return result;
    for (const kind of SAMPLED_OUTBOX_KINDS) {
      for (let round = 0; round < 40; round++) {
        const items = this.o.store.pending(
          this.o.streamId,
          kind,
          this.now(),
          kind === "session-start" ? 1 : BATCH,
        );
        // One end at a time; a session still uploading does not hold the end of the others.
        const ready =
          kind === "session-end"
            ? items.filter((i) => this.sessionDrained(i.sessionId)).slice(0, 1)
            : items;
        if (ready.length === 0) break;
        const before = { ...result };
        await this.send(kind, ready, result);
        if (result.uploaded + result.parked === before.uploaded + before.parked) break;
      }
    }
    return result;
  }

  private async sessionGood(): Promise<boolean> {
    return this.o.session === undefined || (await this.o.session()) === "valid";
  }

  private sessionDrained(sessionId: string): boolean {
    const s = this.o.store;
    return (
      !s.hasPending("session-start", sessionId) &&
      !s.hasPending("sampled-minute", sessionId) &&
      !s.hasPending("seismic-event", sessionId)
    );
  }

  private async send(
    kind: SampledOutboxKind,
    items: SampledOutboxItem[],
    r: SampledFlushResult,
  ): Promise<void> {
    try {
      switch (kind) {
        case "session-start":
          await this.sendStart(items[0] as SampledOutboxItem, r);
          return;
        case "sampled-minute":
          await this.sendWriteOnce(items, r, v2.SampledMinuteRecordSchema, (records) =>
            this.o.provider.writeSampledMinutes(this.o.streamId, records),
          );
          return;
        case "seismic-event":
          await this.sendWriteOnce(items, r, v2.SeismicEventSchema, (records) =>
            this.o.provider.writeSeismicEvents(this.o.streamId, records),
          );
          return;
        case "session-end":
          await this.sendEnd(items[0] as SampledOutboxItem, r);
          return;
        default: {
          const never: never = kind;
          throw new Error(`unknown sampled outbox kind ${String(never)}`);
        }
      }
    } catch (error) {
      const err = dp.mapError(error);
      const transient =
        TRANSIENT.has(err.code) ||
        (err.code === "permission-denied" && !(await this.sessionGood()));
      const sent = items.filter((i) => !this.unreadable.has(i.id));
      if (sent.length > 1 && !transient) {
        // A rejected batch is narrowed to single items so one bad record does not park the rest.
        for (const item of sent) await this.send(kind, [item], r);
        return;
      }
      this.fail(sent, err, transient, r);
    }
  }

  private fail(
    items: SampledOutboxItem[],
    err: dp.DataProviderError,
    transient: boolean,
    r: SampledFlushResult,
  ): void {
    if (transient) {
      for (const i of items) {
        const delay = Math.min(BACKOFF_MAX_MS, 1000 * 2 ** i.attempts);
        this.o.store.markRetry([i.id], `${err.code}: ${err.message}`, this.now() + delay);
      }
      r.retried += items.length;
      return;
    }
    for (const i of items) this.o.store.park(i.id, `${err.code}: ${err.message}`);
    r.parked += items.length;
  }

  /** The record of an item, or null after setting an unreadable one aside. */
  private read<T>(
    item: SampledOutboxItem,
    schema: { parse(value: unknown): T },
    r: SampledFlushResult,
  ): T | null {
    try {
      return schema.parse(JSON.parse(item.payload));
    } catch {
      this.o.store.park(item.id, "invalid-data: unreadable payload");
      this.unreadable.add(item.id);
      r.parked += 1;
      return null;
    }
  }

  private async sendWriteOnce<T>(
    items: SampledOutboxItem[],
    r: SampledFlushResult,
    schema: { parse(value: unknown): T },
    write: (records: T[]) => Promise<dp.WriteMinutesResult>,
  ): Promise<void> {
    const parsed: { item: SampledOutboxItem; payload: T }[] = [];
    for (const item of items) {
      const payload = this.read(item, schema, r);
      if (payload !== null) parsed.push({ item, payload });
    }
    if (parsed.length === 0) return;
    const result = await write(parsed.map((p) => p.payload));
    const existing = new Map(result.existing.map((e) => [e.ts, e.sessionId]));
    const tsOf = (p: unknown): number => {
      const v = p as { ts?: number; onsetTs?: number };
      return v.ts ?? Math.floor(v.onsetTs ?? Number.NaN);
    };
    const uploaded: number[] = [];
    for (const { item, payload } of parsed) {
      const ts = tsOf(payload);
      if (!existing.has(ts) || existing.get(ts) === item.sessionId) uploaded.push(item.id);
      else {
        this.o.store.park(item.id, "conflict: another session's record exists at this key");
        r.parked += 1;
      }
    }
    this.o.store.markUploaded(uploaded);
    r.uploaded += uploaded.length;
  }

  private async sendStart(item: SampledOutboxItem, r: SampledFlushResult): Promise<void> {
    const session = this.read(item, v2.SessionSchema, r);
    if (session === null) return;
    try {
      await this.o.provider.startSession(session);
    } catch (error) {
      if (dp.mapError(error).code !== "already-exists") throw error;
    }
    this.o.store.markUploaded([item.id]);
    r.uploaded += 1;
  }

  private async sendEnd(item: SampledOutboxItem, r: SampledFlushResult): Promise<void> {
    // The provider validates its fields.
    const end = this.read(item, { parse: (v) => v as dp.SessionEnd }, r);
    if (end === null) return;
    try {
      await this.o.provider.endSession(this.o.streamId, item.sessionId, end);
    } catch (error) {
      // `conflict`: the session is already closed (our earlier write whose answer was lost).
      if (dp.mapError(error).code !== "conflict") throw error;
    }
    this.o.store.markUploaded([item.id]);
    r.uploaded += 1;
  }
}

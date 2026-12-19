/**
 * Uploader of the sampled stream's outbox (spec 0097 FR11). Same outcomes as the event outbox
 * (spec 0087 FR12), kept separate so a new kind can never fall into another kind's writer:
 *
 *  - transient (`unavailable`, `rate-limited`, `outcome-unknown`, `unauthenticated`, `internal`)
 *    → retried with exponential backoff (max 5 min); write-once keys make a replay harmless;
 *  - a stored minute/event of the same session → our own earlier write: uploaded;
 *  - anything else (denied, invalid, a different session at the key) → parked with its reason,
 *    counted, never retried blindly, never dropped.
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

  constructor(
    private readonly o: {
      store: SampledStore;
      provider: Provider;
      streamId: string;
      now?: () => number;
    },
  ) {
    this.now = o.now ?? Date.now;
  }

  async flushOnce(): Promise<SampledFlushResult> {
    const result: SampledFlushResult = { uploaded: 0, retried: 0, parked: 0 };
    for (const kind of SAMPLED_OUTBOX_KINDS) {
      for (let round = 0; round < 40; round++) {
        const items = this.o.store.pending(
          kind,
          this.now(),
          kind === "sampled-minute" || kind === "seismic-event" ? BATCH : 1,
        );
        const ready =
          kind === "session-end" ? items.filter((i) => this.sessionDrained(i.sessionId)) : items;
        if (ready.length === 0) break;
        const before = { ...result };
        await this.send(kind, ready, result);
        if (result.uploaded === before.uploaded) break;
      }
    }
    return result;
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
          await this.sendWriteOnce(items, r, (payloads) =>
            this.o.provider.writeSampledMinutes(
              this.o.streamId,
              payloads.map((p) => v2.SampledMinuteRecordSchema.parse(p)),
            ),
          );
          return;
        case "seismic-event":
          await this.sendWriteOnce(items, r, (payloads) =>
            this.o.provider.writeSeismicEvents(
              this.o.streamId,
              payloads.map((p) => v2.SeismicEventSchema.parse(p)),
            ),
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
      if (items.length > 1 && !TRANSIENT.has(dp.mapError(error).code)) {
        // A rejected batch is narrowed to single items so one bad record does not park the rest.
        for (const item of items) await this.send(kind, [item], r);
        return;
      }
      this.fail(items, error, r);
    }
  }

  private fail(items: SampledOutboxItem[], error: unknown, r: SampledFlushResult): void {
    const err = dp.mapError(error);
    if (TRANSIENT.has(err.code)) {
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

  private async sendWriteOnce(
    items: SampledOutboxItem[],
    r: SampledFlushResult,
    write: (payloads: unknown[]) => Promise<dp.WriteMinutesResult>,
  ): Promise<void> {
    const parsed: { item: SampledOutboxItem; payload: unknown }[] = [];
    for (const item of items) {
      try {
        parsed.push({ item, payload: JSON.parse(item.payload) as unknown });
      } catch {
        this.o.store.park(item.id, "invalid-data: unreadable payload");
        r.parked += 1;
      }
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
    try {
      await this.o.provider.startSession(v2.SessionSchema.parse(JSON.parse(item.payload)));
    } catch (error) {
      if (dp.mapError(error).code !== "already-exists") throw error;
    }
    this.o.store.markUploaded([item.id]);
    r.uploaded += 1;
  }

  private async sendEnd(item: SampledOutboxItem, r: SampledFlushResult): Promise<void> {
    const end = JSON.parse(item.payload) as dp.SessionEnd;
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

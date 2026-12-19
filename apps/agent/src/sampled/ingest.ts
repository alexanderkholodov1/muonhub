/**
 * Sampled-stream ingest (spec 0097 FR11; B-SE-02, B-SE-03). Bytes from the source are framed into
 * lines, parsed into frames (device time + one sample per channel), timed through the session
 * anchor and time provenance, kept locally as immutable sample blocks, and processed with the
 * recipe of `@muonhub/seismic`. Complete minutes and catalogue events are committed with their
 * outbox items; discarded minutes and gaps are recorded with their reason. Nothing becomes 0.
 */
import {
  CounterUnwrapper,
  FrameProcessor,
  SEISMIC_FEATURE_RECIPE,
  correctedTime,
  deviceToHostTime,
  emptyFrameOutput,
  type FrameOutput,
  type SessionAnchor,
} from "@muonhub/seismic";
import { v2 } from "@muonhub/shared";
import { LineFramer } from "../framing/framer.js";
import { createFrameParser, type FrameParser } from "./frames.js";
import type { SampledCounters, SampledSessionRow, SampledStore } from "./store.js";

export interface SampledIngestOptions {
  readonly store: SampledStore;
  readonly deviceType: v2.DeviceType;
  readonly streamId: string;
  readonly sessionId: string;
  readonly agentVersion: string;
  readonly timeProvenance: v2.TimeProvenance;
  readonly synthetic: boolean;
  /** Frames per stored raw block (default: one second at the declared rate). */
  readonly blockFrames?: number;
  readonly now?: () => number;
}

export interface IngestReport {
  readonly minutes: number;
  readonly events: number;
  readonly discarded: number;
  readonly gaps: number;
  readonly invalid: string[];
}

export class SampledIngest {
  private readonly framer = new LineFramer();
  private readonly parser: FrameParser;
  private readonly processor: FrameProcessor;
  private readonly unwrapper: CounterUnwrapper;
  private readonly rateHz: number;
  private readonly blockFrames: number;
  private readonly now: () => number;
  private anchor: SessionAnchor | null = null;
  private times: number[] = [];
  private values: number[] = [];
  private session: SampledSessionRow;
  private closed = false;
  /** Records that failed contract validation (a bug guard; never uploaded). */
  readonly invalid: string[] = [];

  constructor(private readonly o: SampledIngestOptions) {
    const sampling = o.deviceType.sampling;
    if (sampling === undefined) throw new Error(`${o.deviceType.id} is not a sampled device type`);
    this.parser = createFrameParser(o.deviceType);
    this.rateHz = sampling.rateHz;
    this.processor = new FrameProcessor(this.parser.channels, this.rateHz);
    this.unwrapper = new CounterUnwrapper(o.deviceType.timeSource.rolloverBits ?? 32);
    this.blockFrames = o.blockFrames ?? Math.max(1, Math.round(this.rateHz));
    this.now = o.now ?? Date.now;
    const startedAt = this.now();
    this.session = {
      id: o.sessionId,
      streamId: o.streamId,
      startedAt,
      endedAt: null,
      endReason: null,
      deviceTypeId: o.deviceType.id,
      deviceTypeVersion: o.deviceType.version,
      rateHz: this.rateHz,
      synthetic: o.synthetic,
      timeProvenance: o.timeProvenance,
      counters: {
        frames: 0,
        malformedLines: 0,
        completeMinutes: 0,
        discardedMinutes: 0,
        gaps: 0,
        events: 0,
      },
    };
    const start: v2.Session = {
      schemaVersion: 2,
      id: o.sessionId,
      streamId: o.streamId,
      startedAt,
      agentVersion: o.agentVersion,
      deviceTypeVersion: o.deviceType.version,
      timeProvenance: o.timeProvenance,
      counters: this.cloudCounters(),
    };
    o.store.transaction(() => {
      o.store.upsertSession(this.session);
      o.store.enqueue(o.streamId, "session-start", o.sessionId, o.sessionId, JSON.stringify(start));
    });
  }

  get counters(): SampledCounters {
    return { ...this.session.counters };
  }

  private cloudCounters(): v2.SessionCounters {
    const c = this.session.counters;
    return {
      completeMinutes: c.completeMinutes,
      discardedPartialMinutes: c.discardedMinutes,
      quarantinedLines: c.malformedLines,
      eventIdGaps: 0,
    };
  }

  /** Feeds one read of the source. */
  push(bytes: Uint8Array, hostTs: number): void {
    if (this.closed) throw new Error("the session is closed");
    const out = emptyFrameOutput();
    for (const line of this.framer.push(bytes, hostTs, "0")) {
      const p = this.parser.parse(line.text);
      if (p.kind === "header") continue;
      if (p.kind === "malformed") {
        this.session.counters.malformedLines += 1;
        continue;
      }
      const deviceMs = this.unwrapper.next(p.deviceMs);
      this.anchor ??= { deviceMs, hostTs: line.hostTs };
      const t = correctedTime(deviceToHostTime(deviceMs, this.anchor), this.o.timeProvenance);
      this.processor.push(t, p.values, out);
      this.session.counters.frames += 1;
      this.times.push(t);
      this.values.push(...p.values);
      if (this.times.length >= this.blockFrames) this.flushBlock();
    }
    this.commit(out);
  }

  /** Ends the session: the open minute is evaluated, open events truncated, the session closed. */
  finish(reason: v2.EndReason): IngestReport {
    if (this.closed) throw new Error("the session is already closed");
    const out = emptyFrameOutput();
    this.processor.finish(out);
    this.flushBlock();
    this.commit(out);
    this.closed = true;
    const endedAt = Math.max(this.now(), this.session.startedAt);
    this.session = { ...this.session, endedAt, endReason: reason };
    const end = { endedAt, endReason: reason, counters: this.cloudCounters() };
    this.o.store.transaction(() => {
      this.o.store.upsertSession(this.session);
      this.o.store.enqueue(
        this.o.streamId,
        "session-end",
        this.o.sessionId,
        this.o.sessionId,
        JSON.stringify(end),
      );
    });
    const c = this.session.counters;
    return {
      minutes: c.completeMinutes,
      events: c.events,
      discarded: c.discardedMinutes,
      gaps: c.gaps,
      invalid: [...this.invalid],
    };
  }

  private flushBlock(): void {
    if (this.times.length === 0) return;
    const times = Float64Array.from(this.times);
    this.o.store.appendBlock({
      sessionId: this.o.sessionId,
      startTs: times[0] as number,
      endTs: times[times.length - 1] as number,
      channels: this.parser.channels.length,
      times,
      values: Float64Array.from(this.values),
    });
    this.times = [];
    this.values = [];
  }

  private commit(out: FrameOutput): void {
    if (out.minutes.length + out.events.length + out.gaps.length + out.discarded.length === 0) {
      this.o.store.upsertSession(this.session);
      return;
    }
    const { store, streamId, sessionId } = this.o;
    const recipe = { id: SEISMIC_FEATURE_RECIPE.id, version: SEISMIC_FEATURE_RECIPE.version };
    store.transaction(() => {
      for (const m of out.minutes) {
        const record = v2.SampledMinuteRecordSchema.safeParse({
          schemaVersion: 2,
          ts: m.ts,
          sessionId,
          recipe,
          rateHz: this.rateHz,
          unit: "count",
          channels: m.channels,
        });
        if (!record.success) {
          this.invalid.push(`minute ${m.ts}: ${record.error.message}`);
          continue;
        }
        if (store.commitMinute(streamId, record.data) === "stored") {
          this.session.counters.completeMinutes += 1;
        }
      }
      for (const e of out.events) {
        // Catalogue times are whole milliseconds (RTDB keys); the duration follows from them.
        const onsetTs = Math.round(e.onsetTs);
        const endTs = Math.round(e.endTs);
        const event = v2.SeismicEventSchema.safeParse({
          schemaVersion: 2,
          sessionId,
          recipe,
          channel: e.channel,
          onsetTs,
          endTs,
          durationMs: endTs - onsetTs,
          peak: e.peak,
          maxRatio: e.maxRatio,
          truncated: e.truncated,
        });
        if (!event.success) {
          this.invalid.push(`event ${onsetTs}: ${event.error.message}`);
          continue;
        }
        if (store.commitEvent(streamId, v2.seismicEventKey(event.data), event.data) === "stored") {
          this.session.counters.events += 1;
        }
      }
      for (const g of out.gaps) {
        store.recordGap(sessionId, g.fromTs, g.toTs, g.cause);
        this.session.counters.gaps += 1;
      }
      for (const d of out.discarded) {
        store.recordDiscard(sessionId, d.ts, d.reason, d.samples);
        this.session.counters.discardedMinutes += 1;
      }
      store.upsertSession(this.session);
    });
  }
}

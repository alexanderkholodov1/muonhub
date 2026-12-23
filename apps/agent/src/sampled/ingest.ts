/**
 * Sampled-stream ingest (spec 0097 FR11; B-SE-02, B-SE-03). Bytes from the source are framed into
 * lines, parsed into frames (device time + one sample per channel), timed through the session
 * anchor and time provenance, kept locally as immutable sample blocks, and processed with the
 * recipe of `@muonhub/seismic`. Complete minutes and catalogue events are committed with their
 * outbox items; discarded minutes and gaps are recorded with their reason. Nothing becomes 0.
 *
 * The device's counter gives the time between samples and the host's clock where they sit. When the
 * two disagree by more than 2 s (the device restarted, its counter jumped, the host clock was set),
 * no time in the session can be trusted any more: it ends and a new one starts. One impossible
 * line alone is a garbled line: it is left out and counted.
 */
import {
  CounterUnwrapper,
  FrameProcessor,
  SEISMIC_FEATURE_RECIPE,
  correctedTime,
  deviceToHostTime,
  emptyFrameOutput,
  type CounterReading,
  type FrameOutput,
  type SessionAnchor,
} from "@muonhub/seismic";
import { v2 } from "@muonhub/shared";
import { LineFramer } from "../framing/framer.js";
import { createFrameParser, type FrameParser } from "./frames.js";
import type { SampledCounters, SampledSessionRow, SampledStore } from "./store.js";

/** Largest disagreement (ms) between the device's counter and the host's clock. */
export const MAX_DIVERGENCE_MS = 2000;
/** A device that falls behind may be a slow read that will catch up; longer than this, it is not. */
const MAX_BEHIND_MS = 30_000;
/** Device time (s) after which one lost frame no longer looks like another rate. */
const RATE_CHECK_S = 300;
const MAX_RATE_DIFFERENCE = 1e-4;

export interface SampledIngestOptions {
  readonly store: SampledStore;
  readonly deviceType: v2.DeviceType;
  readonly streamId: string;
  /** The first session; `newSessionId` names those that follow a restart of the device. */
  readonly sessionId: string;
  readonly newSessionId: () => string;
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
  /** Sessions of the run: more than one when the device restarted or a clock jumped. */
  readonly sessions: number;
  /** Frames per second of device time over the last session, when it lasted a minute or more. */
  readonly measuredRateHz?: number;
}

export class SampledIngest {
  private readonly framer = new LineFramer();
  private readonly parser: FrameParser;
  private processor: FrameProcessor;
  private unwrapper: CounterUnwrapper;
  private readonly rateHz: number;
  private readonly blockFrames: number;
  private readonly now: () => number;
  private anchor: SessionAnchor | null = null;
  private firstMs = 0;
  private lastMs = 0;
  /** The previous line did not fit the session's clock. */
  private suspect = false;
  private behindSince: number | null = null;
  private heldGap: FrameOutput["gaps"][number] | null = null;
  private totals = { minutes: 0, events: 0, discarded: 0, gaps: 0, sessions: 0 };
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
    this.unwrapper = new CounterUnwrapper(o.deviceType.timeSource.rolloverBits);
    this.blockFrames = o.blockFrames ?? Math.max(1, Math.round(this.rateHz));
    this.now = o.now ?? Date.now;
    this.session = this.openSession(o.sessionId, this.now());
  }

  private openSession(id: string, startedAt: number): SampledSessionRow {
    const o = this.o;
    const session: SampledSessionRow = {
      id,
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
      id,
      streamId: o.streamId,
      startedAt,
      agentVersion: o.agentVersion,
      deviceTypeVersion: o.deviceType.version,
      timeProvenance: o.timeProvenance,
      counters: {
        completeMinutes: 0,
        discardedPartialMinutes: 0,
        quarantinedLines: 0,
        eventIdGaps: 0,
      },
    };
    o.store.transaction(() => {
      o.store.upsertSession(session);
      o.store.enqueue(o.streamId, "session-start", id, id, JSON.stringify(start));
    });
    return session;
  }

  get counters(): SampledCounters {
    return { ...this.session.counters };
  }

  /** Frames per second of device time in the session, once it has lasted `minSeconds`. */
  private measuredRate(minSeconds: number): number | undefined {
    const seconds = (this.lastMs - this.firstMs) / 1000;
    if (this.anchor === null || seconds < minSeconds) return undefined;
    return (this.session.counters.frames - 1) / seconds;
  }

  /** What to tell the person when frames do not arrive at the declared rate; null when they do. */
  rateWarning(): string | null {
    const rate = this.measuredRate(RATE_CHECK_S);
    if (rate === undefined || Math.abs(rate / this.rateHz - 1) <= MAX_RATE_DIFFERENCE) return null;
    return `${rate.toFixed(3)} samples/s received and the device type declares ${this.rateHz}: samples are being lost or the declared rate is wrong; minutes whose count does not match are discarded`;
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
    let out = emptyFrameOutput();
    for (const line of this.framer.push(bytes, hostTs, "0")) {
      const p = this.parser.parse(line.text);
      if (p.kind === "header") continue;
      if (p.kind === "malformed") {
        this.session.counters.malformedLines += 1;
        continue;
      }
      let reading = this.unwrapper.peek(p.ticks);
      if (reading.kind === "invalid") {
        this.session.counters.malformedLines += 1;
        continue;
      }
      if (!this.fits(reading, line.hostTs)) {
        if (!this.suspect) {
          this.suspect = true;
          this.session.counters.malformedLines += 1;
          continue;
        }
        this.commit(out);
        out = emptyFrameOutput();
        this.restart(reading.kind === "backward" ? "reset" : "clockStep", line.hostTs);
      }
      reading = this.unwrapper.next(p.ticks);
      if (reading.kind !== "ok") continue; // never: it fits, or the counter is a fresh one
      this.suspect = false;
      const deviceMs = reading.value * this.parser.msPerTick;
      if (this.anchor === null) {
        this.anchor = { deviceMs, hostTs: line.hostTs };
        this.firstMs = deviceMs;
      }
      this.lastMs = deviceMs;
      const t = correctedTime(deviceToHostTime(deviceMs, this.anchor), this.o.timeProvenance);
      this.processor.push(t, p.values, out);
      this.session.counters.frames += 1;
      this.times.push(t);
      this.values.push(...p.values);
      if (this.times.length >= this.blockFrames) this.flushBlock();
    }
    this.commit(out);
  }

  /** Whether a reading agrees with the host's clock since the session's first line. */
  private fits(reading: CounterReading, hostTs: number): boolean {
    if (reading.kind !== "ok") return false;
    if (this.anchor === null) return true;
    const ahead = deviceToHostTime(reading.value * this.parser.msPerTick, this.anchor) - hostTs;
    if (ahead >= -MAX_DIVERGENCE_MS) {
      this.behindSince = null;
      return ahead <= MAX_DIVERGENCE_MS;
    }
    this.behindSince ??= hostTs;
    return hostTs - this.behindSince <= MAX_BEHIND_MS;
  }

  private restart(reason: v2.EndReason, at: number): void {
    this.closeSession(reason, at);
    this.processor = new FrameProcessor(this.parser.channels, this.rateHz);
    this.unwrapper = new CounterUnwrapper(this.o.deviceType.timeSource.rolloverBits);
    this.anchor = null;
    this.behindSince = null;
    this.session = this.openSession(this.o.newSessionId(), at);
  }

  /** Ends the session: the open minute is evaluated, open events truncated, the session closed. */
  finish(reason: v2.EndReason): IngestReport {
    if (this.closed) throw new Error("the session is already closed");
    const measuredRateHz = this.measuredRate(60);
    this.closeSession(reason, this.now());
    this.closed = true;
    return {
      ...this.totals,
      invalid: [...this.invalid],
      ...(measuredRateHz === undefined ? {} : { measuredRateHz }),
    };
  }

  private closeSession(reason: v2.EndReason, at: number): void {
    const out = emptyFrameOutput();
    this.processor.finish(out);
    this.flushBlock();
    this.commit(out);
    this.releaseGap();
    const endedAt = Math.max(at, this.session.startedAt);
    this.session = { ...this.session, endedAt, endReason: reason };
    const end = { endedAt, endReason: reason, counters: this.cloudCounters() };
    this.o.store.transaction(() => {
      this.o.store.upsertSession(this.session);
      this.o.store.enqueue(
        this.o.streamId,
        "session-end",
        this.session.id,
        this.session.id,
        JSON.stringify(end),
      );
    });
    const c = this.session.counters;
    this.totals = {
      minutes: this.totals.minutes + c.completeMinutes,
      events: this.totals.events + c.events,
      discarded: this.totals.discarded + c.discardedMinutes,
      gaps: this.totals.gaps + c.gaps,
      sessions: this.totals.sessions + 1,
    };
  }

  private releaseGap(): void {
    const g = this.heldGap;
    if (g === null) return;
    this.heldGap = null;
    this.o.store.recordGap(this.session.id, g.fromTs, g.toTs, g.cause);
    this.session.counters.gaps += 1;
    this.o.store.upsertSession(this.session);
  }

  private flushBlock(): void {
    if (this.times.length === 0) return;
    const times = Float64Array.from(this.times);
    this.o.store.appendBlock({
      sessionId: this.session.id,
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
    if (out.gaps.length === 0) this.releaseGap();
    if (out.minutes.length + out.events.length + out.gaps.length + out.discarded.length === 0) {
      this.o.store.upsertSession(this.session);
      return;
    }
    const { store, streamId } = this.o;
    const sessionId = this.session.id;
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
        } else {
          // The minute is already stored (a clock set back): the first one stays.
          store.recordDiscard(sessionId, m.ts, "duplicate", m.channels[0]?.samples ?? 0);
          this.session.counters.discardedMinutes += 1;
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
        // Gaps that touch are one (a device slower than declared has one after every sample).
        const held = this.heldGap;
        if (held !== null && held.cause === g.cause && held.toTs === g.fromTs) {
          this.heldGap = { ...held, toTs: g.toTs };
        } else {
          this.releaseGap();
          this.heldGap = g;
        }
      }
      for (const d of out.discarded) {
        store.recordDiscard(sessionId, d.ts, d.reason, d.samples);
        this.session.counters.discardedMinutes += 1;
      }
      store.upsertSession(this.session);
    });
  }
}

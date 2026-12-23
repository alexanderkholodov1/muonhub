/**
 * Streaming per-minute features and the STA/LTA event catalogue (spec 0097 FR2–FR4), recipe
 * `seismic-minute-features` (see recipe.ts for every definition). The same code runs in the agent
 * (sample by sample) and in a verifier recomputing a segment from its start, so both agree exactly.
 */
import { BiquadCascade, bandPassSections } from "./biquad.js";
import { SEISMIC_FEATURE_RECIPE, type FeatureRecipe } from "./recipe.js";

export const MINUTE_MS = 60_000;

export interface ChannelMinuteFeatures {
  readonly channel: number;
  readonly samples: number;
  readonly mean: number;
  readonly rms: number;
  readonly peak: number;
  readonly min: number;
  readonly max: number;
  /** Absent (never 0) when the minute overlaps warm-up. */
  readonly bandRms?: number | undefined;
  /** Absent (never 0) when the minute overlaps warm-up. */
  readonly triggers?: number | undefined;
  readonly warmup: boolean;
}

export type DiscardReason = "partial" | "gap" | "rate" | "time-step";

export interface MinuteDiscard {
  readonly ts: number;
  readonly channel: number;
  readonly reason: DiscardReason;
  readonly samples: number;
}

export type GapCause = "gap" | "time-step";

export interface GapInterval {
  readonly channel: number;
  /** Time of the last sample before the gap. */
  readonly fromTs: number;
  /** Time of the first sample after the gap. */
  readonly toTs: number;
  readonly cause: GapCause;
}

export interface CatalogueEvent {
  readonly channel: number;
  readonly onsetTs: number;
  readonly endTs: number;
  readonly durationMs: number;
  /** max |y| of the band-passed signal during the event (counts). */
  readonly peak: number;
  readonly maxRatio: number;
  readonly truncated: boolean;
}

export interface ChannelOutput {
  readonly minutes: (ChannelMinuteFeatures & { readonly ts: number })[];
  readonly discarded: MinuteDiscard[];
  readonly gaps: GapInterval[];
  readonly events: CatalogueEvent[];
}

export function emptyChannelOutput(): ChannelOutput {
  return { minutes: [], discarded: [], gaps: [], events: [] };
}

interface MinuteAcc {
  ts: number;
  values: number[];
  bandSumSq: number;
  warmup: boolean;
  triggers: number;
  /** A segment started inside this minute: "session" (first segment) or "gap". */
  startedBy: "session" | "gap" | "time-step" | null;
  /** The segment ended inside this minute. */
  endedBy: "session" | "gap" | "time-step" | null;
}

interface OpenEvent {
  onsetTs: number;
  peak: number;
  maxRatio: number;
  lastTs: number;
}

/** Streaming processor of one channel at a declared rate. */
export class ChannelProcessor {
  private readonly filter: BiquadCascade;
  private readonly nSta: number;
  private readonly nLta: number;
  private readonly period: number;
  private readonly expected: number;
  private readonly cf: Float64Array;
  private k = 0;
  private staSum = 0;
  private ltaSum = 0;
  private offset = 0;
  private warmEnd = 0;
  private lastT: number | null = null;
  private minute: MinuteAcc | null = null;
  private event: OpenEvent | null = null;
  private started = false;
  /** How the current segment began, recorded on the first minute that receives a sample. */
  private pendingStart: "session" | "gap" | "time-step" | null = null;

  constructor(
    readonly channel: number,
    readonly rateHz: number,
    private readonly recipe: FeatureRecipe = SEISMIC_FEATURE_RECIPE,
  ) {
    if (!(rateHz > 2 * recipe.passband.highHz)) {
      throw new RangeError("the sample rate must exceed twice the band-pass upper edge");
    }
    this.filter = new BiquadCascade(
      bandPassSections(recipe.passband.lowHz, recipe.passband.highHz, rateHz),
    );
    this.nSta = Math.max(1, Math.round(recipe.staS * rateHz));
    this.nLta = Math.max(this.nSta + 1, Math.round(recipe.ltaS * rateHz));
    this.period = 1000 / rateHz;
    this.expected = Math.round(60 * rateHz);
    this.cf = new Float64Array(this.nLta);
  }

  /** Adds one sample at time `t` (epoch ms). */
  push(t: number, x: number, out: ChannelOutput): void {
    if (!Number.isFinite(t) || !Number.isFinite(x)) {
      throw new RangeError("samples and times must be finite numbers");
    }
    if (this.lastT !== null) {
      const dt = t - this.lastT;
      if (dt <= 0 || dt > this.recipe.gapFactor * this.period) {
        const cause: GapCause = dt <= 0 ? "time-step" : "gap";
        out.gaps.push({ channel: this.channel, fromTs: this.lastT, toTs: t, cause });
        this.endSegment(cause, out);
        this.startSegment(t, x, cause);
      }
    } else {
      this.startSegment(t, x, this.started ? "gap" : "session");
    }
    this.started = true;
    this.sample(t, x, out);
  }

  /** Ends the input (session end): the open minute is evaluated, an open event is truncated. */
  finish(out: ChannelOutput): void {
    if (this.lastT === null) return;
    this.endSegment("session", out);
    this.lastT = null;
  }

  private startSegment(t: number, x: number, by: "session" | "gap" | "time-step"): void {
    this.filter.reset();
    this.cf.fill(0);
    this.k = 0;
    this.staSum = 0;
    this.ltaSum = 0;
    this.offset = x;
    this.warmEnd = t + (this.recipe.ltaS + this.recipe.settleS) * 1000;
    this.event = null;
    this.pendingStart = by;
  }

  private endSegment(by: "session" | "gap" | "time-step", out: ChannelOutput): void {
    if (this.event !== null) this.closeEvent(this.event.lastTs, true, out);
    if (this.minute !== null) {
      this.minute.endedBy = by;
      this.finalizeMinute(out);
    }
  }

  private sample(t: number, x: number, out: ChannelOutput): void {
    const m = Math.floor(t / MINUTE_MS) * MINUTE_MS;
    if (this.minute !== null && this.minute.ts !== m) this.finalizeMinute(out);
    if (this.minute === null) {
      this.minute = {
        ts: m,
        values: [],
        bandSumSq: 0,
        warmup: false,
        triggers: 0,
        startedBy: null,
        endedBy: null,
      };
    }
    const acc = this.minute;
    if (this.pendingStart !== null) {
      acc.startedBy = this.pendingStart;
      this.pendingStart = null;
    }
    acc.values.push(x);

    const y = this.filter.step(x - this.offset);
    const c = y * y;
    const slot = this.k % this.nLta;
    const leaving = this.k >= this.nLta ? (this.cf[slot] as number) : 0;
    this.cf[slot] = c;
    this.ltaSum += c - leaving;
    const staLeaving =
      this.k >= this.nSta ? (this.cf[(this.k - this.nSta) % this.nLta] as number) : 0;
    this.staSum += c - staLeaving;
    this.k += 1;
    if (this.k % this.nLta === 0) this.resum();

    const warm = t < this.warmEnd || this.k < this.nLta;
    if (warm) {
      acc.warmup = true;
    } else {
      acc.bandSumSq += c;
      const lta = this.ltaSum / this.nLta;
      const ratio = lta > 0 ? this.staSum / this.nSta / lta : 0;
      this.trigger(t, Math.abs(y), ratio, out);
    }
    this.lastT = t;
  }

  /** Recomputes the running sums from the buffer (bounds floating-point drift; deterministic). */
  private resum(): void {
    let lta = 0;
    for (let i = 0; i < this.nLta; i++) lta += this.cf[i] as number;
    let sta = 0;
    for (let i = 1; i <= this.nSta; i++) sta += this.cf[(this.k - i) % this.nLta] as number;
    this.ltaSum = lta;
    this.staSum = sta;
  }

  private trigger(t: number, absY: number, ratio: number, out: ChannelOutput): void {
    const ev = this.event;
    if (ev === null) {
      if (ratio >= this.recipe.triggerOn) {
        this.event = { onsetTs: t, peak: absY, maxRatio: ratio, lastTs: t };
        (this.minute as MinuteAcc).triggers += 1;
      }
      return;
    }
    ev.lastTs = t;
    if (absY > ev.peak) ev.peak = absY;
    if (ratio > ev.maxRatio) ev.maxRatio = ratio;
    if (ratio < this.recipe.triggerOff) this.closeEvent(t, false, out);
    else if (t - ev.onsetTs >= this.recipe.maxEventS * 1000) this.closeEvent(t, true, out);
  }

  private closeEvent(endTs: number, truncated: boolean, out: ChannelOutput): void {
    const ev = this.event;
    if (ev === null) return;
    out.events.push({
      channel: this.channel,
      onsetTs: ev.onsetTs,
      endTs,
      durationMs: endTs - ev.onsetTs,
      peak: ev.peak,
      maxRatio: ev.maxRatio,
      truncated,
    });
    this.event = null;
  }

  private finalizeMinute(out: ChannelOutput): void {
    const acc = this.minute;
    this.minute = null;
    if (acc === null) return;
    const n = acc.values.length;
    if (Math.abs(n - this.expected) > this.recipe.completeTolerance) {
      const boundary = acc.startedBy ?? acc.endedBy;
      const reason: DiscardReason =
        boundary === null ? "rate" : boundary === "session" ? "partial" : boundary;
      out.discarded.push({ ts: acc.ts, channel: this.channel, reason, samples: n });
      return;
    }
    out.minutes.push({ ts: acc.ts, ...minuteFeatures(this.channel, acc) });
  }
}

function minuteFeatures(channel: number, acc: MinuteAcc): ChannelMinuteFeatures {
  const v = acc.values;
  const n = v.length;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const x of v) {
    sum += x;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  // Rounding may put the mean of equal values just outside them.
  const mean = Math.min(max, Math.max(min, sum / n));
  let ss = 0;
  let peak = 0;
  for (const x of v) {
    const d = x - mean;
    ss += d * d;
    if (Math.abs(d) > peak) peak = Math.abs(d);
  }
  const base = { channel, samples: n, mean, rms: Math.sqrt(ss / n), peak, min, max };
  if (acc.warmup) return { ...base, warmup: true };
  return { ...base, bandRms: Math.sqrt(acc.bandSumSq / n), triggers: acc.triggers, warmup: false };
}

/** Features of one minute for all channels of a frame-based (multi-channel) device. */
export interface MinuteFeatures {
  readonly ts: number;
  readonly channels: ChannelMinuteFeatures[];
}

export interface FrameOutput {
  readonly minutes: MinuteFeatures[];
  readonly discarded: MinuteDiscard[];
  readonly gaps: GapInterval[];
  readonly events: CatalogueEvent[];
}

export function emptyFrameOutput(): FrameOutput {
  return { minutes: [], discarded: [], gaps: [], events: [] };
}

/**
 * Processor of a device that delivers all channels in one frame (one time per line). A minute is
 * complete only when every channel's minute is complete.
 */
export class FrameProcessor {
  private readonly channels: ChannelProcessor[];
  /** The last minute reported: each one is reported once, as complete or as discarded. */
  private reported = Number.NEGATIVE_INFINITY;

  constructor(
    channelIds: readonly number[],
    rateHz: number,
    recipe: FeatureRecipe = SEISMIC_FEATURE_RECIPE,
  ) {
    if (channelIds.length === 0) throw new RangeError("at least one channel");
    this.channels = channelIds.map((c) => new ChannelProcessor(c, rateHz, recipe));
  }

  push(t: number, values: readonly number[], out: FrameOutput): void {
    if (values.length !== this.channels.length) {
      throw new RangeError(`expected ${this.channels.length} values, got ${values.length}`);
    }
    const parts = this.channels.map((p, i) => {
      const o = emptyChannelOutput();
      p.push(t, values[i] as number, o);
      return o;
    });
    this.merge(parts, out);
  }

  finish(out: FrameOutput): void {
    const parts = this.channels.map((p) => {
      const o = emptyChannelOutput();
      p.finish(o);
      return o;
    });
    this.merge(parts, out);
  }

  private merge(parts: ChannelOutput[], out: FrameOutput): void {
    // Gaps are shared by all channels of a frame: reported once (channel of the first).
    const first = parts[0] as ChannelOutput;
    out.gaps.push(...first.gaps);
    for (const p of parts) out.events.push(...p.events);
    const byTs = new Map<number, { complete: ChannelMinuteFeatures[]; discard?: MinuteDiscard }>();
    for (const p of parts) {
      for (const m of p.minutes) {
        const { ts: minuteTs, ...features } = m;
        const e = byTs.get(minuteTs) ?? { complete: [] };
        e.complete.push(features);
        byTs.set(minuteTs, e);
      }
      for (const d of p.discarded) {
        const e = byTs.get(d.ts) ?? { complete: [] };
        e.discard ??= d;
        byTs.set(d.ts, e);
      }
    }
    for (const [ts, e] of [...byTs.entries()].sort((a, b) => a[0] - b[0])) {
      if (ts <= this.reported) continue;
      this.reported = ts;
      if (e.discard === undefined && e.complete.length === this.channels.length) {
        out.minutes.push({ ts, channels: e.complete });
      } else {
        out.discarded.push(
          e.discard ?? { ts, channel: -1, reason: "rate", samples: e.complete[0]?.samples ?? 0 },
        );
      }
    }
  }
}

/** Batch form: processes time-ordered frames and finishes. Used to recompute and verify. */
export function computeFrameFeatures(
  times: readonly number[],
  frames: readonly (readonly number[])[],
  channelIds: readonly number[],
  rateHz: number,
  recipe: FeatureRecipe = SEISMIC_FEATURE_RECIPE,
): FrameOutput {
  if (times.length !== frames.length) throw new RangeError("times and frames differ in length");
  const p = new FrameProcessor(channelIds, rateHz, recipe);
  const out = emptyFrameOutput();
  for (let i = 0; i < times.length; i++) p.push(times[i] as number, frames[i] as number[], out);
  p.finish(out);
  return out;
}

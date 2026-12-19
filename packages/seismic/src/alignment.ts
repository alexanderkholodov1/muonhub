/**
 * Time alignment (spec 0097 FR5; B-SE-03). Sample times come from the device's millisecond counter
 * anchored to host time at the session start; the session's time provenance then gives the
 * corrected time. Seismic and particle-rate minutes are joined by minute start, each row carrying
 * how well the two clocks are known; a missing side stays missing.
 */
import { MINUTE_MS } from "./features.js";

/** Time provenance of a session (structurally the `TimeProvenance` contract of spec 0083). */
export interface TimeProvenanceLike {
  readonly source: "ntp" | "rtc" | "gps" | "none";
  /** Host clock minus reference time (ms) when measured; corrected = host − offsetMs. */
  readonly offsetMs: number;
  readonly driftPpm?: number | undefined;
  readonly measuredAt: number;
}

/**
 * Unwraps a device counter of `bits` width (e.g. 32 for Arduino millis()) into a monotonic value.
 * A backward step larger than half the range is a rollover; a smaller one is kept (a clock step the
 * segmenter reports as `time-step`).
 */
export class CounterUnwrapper {
  private readonly range: number;
  private last: number | null = null;
  private wraps = 0;

  constructor(readonly bits = 32) {
    if (!Number.isInteger(bits) || bits < 8 || bits > 52) throw new RangeError("bits in [8, 52]");
    this.range = 2 ** bits;
  }

  next(raw: number): number {
    if (this.last !== null && raw < this.last && this.last - raw > this.range / 2) this.wraps += 1;
    this.last = raw;
    return raw + this.wraps * this.range;
  }
}

export interface SessionAnchor {
  /** Unwrapped device counter (ms) of the first line of the session. */
  readonly deviceMs: number;
  /** Host time (epoch ms) when that line was received. */
  readonly hostTs: number;
}

/** Host time of a sample from its unwrapped device counter. */
export function deviceToHostTime(deviceMs: number, anchor: SessionAnchor): number {
  return anchor.hostTs + (deviceMs - anchor.deviceMs);
}

/** Corrected (reference) time of a host time under the session's provenance. */
export function correctedTime(hostTs: number, provenance: TimeProvenanceLike): number {
  return hostTs - provenance.offsetMs;
}

/**
 * Nominal 1σ uncertainty of a corrected time (ms) by source: GPS 1 ms, NTP 50 ms, RTC 1 s at the
 * measurement plus |drift|·elapsed; `none` is unknown (Infinity). These are conservative orders of
 * magnitude for minute alignment, not a clock model.
 */
export function timeUncertaintyMs(provenance: TimeProvenanceLike, at: number): number {
  const base = { gps: 1, ntp: 50, rtc: 1000, none: Number.POSITIVE_INFINITY }[provenance.source];
  const drift = Math.abs(provenance.driftPpm ?? 0) * 1e-6 * Math.abs(at - provenance.measuredAt);
  return base + drift;
}

export interface AlignedRow<A, B> {
  readonly ts: number;
  readonly a?: A;
  readonly b?: B;
  /** Combined 1σ of the two clocks (ms); Infinity when either is unknown. */
  readonly uncertaintyMs: number;
  /** True when the clock uncertainty is not small against a minute (≥ 1 s) or unknown. */
  readonly uncertain: boolean;
}

/**
 * Joins two minute series by minute start over the union of their minutes. Inputs must be minute
 * starts (multiples of 60 000 ms); duplicates are rejected (minutes are write-once).
 */
export function alignMinutes<A extends { ts: number }, B extends { ts: number }>(
  a: readonly A[],
  b: readonly B[],
  provenanceA?: TimeProvenanceLike,
  provenanceB?: TimeProvenanceLike,
): AlignedRow<A, B>[] {
  const index = <T extends { ts: number }>(rows: readonly T[]): Map<number, T> => {
    const m = new Map<number, T>();
    for (const r of rows) {
      if (r.ts % MINUTE_MS !== 0) throw new RangeError(`not a minute start: ${r.ts}`);
      if (m.has(r.ts)) throw new RangeError(`duplicate minute: ${r.ts}`);
      m.set(r.ts, r);
    }
    return m;
  };
  const ma = index(a);
  const mb = index(b);
  const keys = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => x - y);
  return keys.map((ts) => {
    const ua =
      provenanceA === undefined ? Number.POSITIVE_INFINITY : timeUncertaintyMs(provenanceA, ts);
    const ub =
      provenanceB === undefined ? Number.POSITIVE_INFINITY : timeUncertaintyMs(provenanceB, ts);
    const uncertaintyMs = Math.hypot(ua, ub);
    const row: { ts: number; a?: A; b?: B; uncertaintyMs: number; uncertain: boolean } = {
      ts,
      uncertaintyMs,
      uncertain: !(uncertaintyMs < 1000),
    };
    const ra = ma.get(ts);
    const rb = mb.get(ts);
    if (ra !== undefined) row.a = ra;
    if (rb !== undefined) row.b = rb;
    return row;
  });
}

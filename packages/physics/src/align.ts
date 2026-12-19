/**
 * Alignment of per-minute series to common bins (spec 0095 FR1).
 *
 * Per series and bin: ΣN and Σlive. The rate of a bin is ΣN / Σlive (live-time weighting: minutes
 * with more live time weigh more), σ = √ΣN / Σlive from the raw counts. A minute without measured
 * live time counts its nominal 60 s and marks the bin `uncorrected`. A bin below the minimum
 * coverage is absent for that series, and a comparison bin exists only where every series is
 * present: a gap is never a zero (ADR-006).
 */
import { provenance, type Provenance } from "./provenance.js";

const MINUTE_MS = 60_000;

/** The part of a minute record alignment needs (`v2.MinuteRecord` fits it). */
export interface MinuteCounts {
  readonly ts: number;
  readonly n: number;
  /** Measured live time; absent for nominal minutes. */
  readonly liveMs?: number | undefined;
}

export interface BinValue {
  readonly start: number;
  /** Complete minutes stored in the bin. */
  readonly minutes: number;
  /** ΣN of raw counts. */
  readonly counts: number;
  /** Σ live time (s), nominal 60 s for minutes without a measured live time. */
  readonly liveS: number;
  /** Σ nominal time (s) = minutes · 60. */
  readonly nominalS: number;
  /** True when at least one minute had no measured live time. */
  readonly uncorrected: boolean;
  /** Stored minutes over the minutes the bin spans (0–1). */
  readonly coverage: number;
}

export interface AlignOptions {
  readonly fromTs: number;
  readonly toTs: number;
  /** Bin width (ms), a multiple of one minute. */
  readonly binMs: number;
  /** Minimum coverage of a bin for it to be present (0–1). Default 0.5. */
  readonly minCoverage?: number;
}

export interface AlignedSeries {
  readonly binMs: number;
  /** Starts of the bins where every series is present. */
  readonly starts: readonly number[];
  /** `values[s][i]` = bin i of series s. */
  readonly values: readonly (readonly BinValue[])[];
  /** Bins of the range where at least one series was absent. */
  readonly absentBins: number;
  readonly totalBins: number;
  readonly provenance: Provenance;
}

function validateOptions(opts: AlignOptions): void {
  if (!Number.isFinite(opts.binMs) || opts.binMs < MINUTE_MS || opts.binMs % MINUTE_MS !== 0) {
    throw new RangeError(`binMs must be a positive multiple of 60 000, got ${opts.binMs}`);
  }
  if (!(opts.toTs > opts.fromTs)) throw new RangeError("toTs must be after fromTs");
  const c = opts.minCoverage ?? 0.5;
  if (!(c > 0 && c <= 1)) throw new RangeError(`minCoverage must be in (0, 1], got ${c}`);
}

/** One series to bins over [fromTs, toTs); absent bins are `undefined`. */
export function binSeries(
  minutes: readonly MinuteCounts[],
  opts: AlignOptions,
): (BinValue | undefined)[] {
  validateOptions(opts);
  const minCoverage = opts.minCoverage ?? 0.5;
  const nBins = Math.ceil((opts.toTs - opts.fromTs) / opts.binMs);
  const acc = Array.from({ length: nBins }, () => ({
    minutes: 0,
    counts: 0,
    liveS: 0,
    uncorrected: false,
  }));
  const seen = new Set<number>();
  for (const m of minutes) {
    if (m.ts < opts.fromTs || m.ts >= opts.toTs || seen.has(m.ts)) continue;
    if (!Number.isInteger(m.n) || m.n < 0) throw new RangeError(`invalid count at ${m.ts}`);
    seen.add(m.ts);
    const a = acc[Math.floor((m.ts - opts.fromTs) / opts.binMs)] as (typeof acc)[number];
    a.minutes++;
    a.counts += m.n;
    if (m.liveMs === undefined) {
      a.liveS += 60;
      a.uncorrected = true;
    } else {
      a.liveS += m.liveMs / 1000;
    }
  }
  const binMinutes = opts.binMs / MINUTE_MS;
  return acc.map((a, i) => {
    const coverage = a.minutes / binMinutes;
    if (a.minutes === 0 || coverage < minCoverage) return undefined;
    return {
      start: opts.fromTs + i * opts.binMs,
      minutes: a.minutes,
      counts: a.counts,
      liveS: a.liveS,
      nominalS: a.minutes * 60,
      uncorrected: a.uncorrected,
      coverage,
    };
  });
}

/** Two or more series on common bins; only bins where all are present are kept. */
export function alignSeries(
  series: readonly (readonly MinuteCounts[])[],
  opts: AlignOptions,
): AlignedSeries {
  if (series.length < 1) throw new RangeError("alignSeries needs at least one series");
  const binned = series.map((s) => binSeries(s, opts));
  const totalBins = (binned[0] as (BinValue | undefined)[]).length;
  const starts: number[] = [];
  const values: BinValue[][] = series.map(() => []);
  for (let i = 0; i < totalBins; i++) {
    const row = binned.map((b) => b[i]);
    if (row.some((v) => v === undefined)) continue;
    starts.push(opts.fromTs + i * opts.binMs);
    row.forEach((v, s) => (values[s] as BinValue[]).push(v as BinValue));
  }
  return {
    binMs: opts.binMs,
    starts,
    values,
    absentBins: totalBins - starts.length,
    totalBins,
    provenance: provenance(
      "alignSeries",
      { binMs: opts.binMs, minCoverage: opts.minCoverage ?? 0.5, series: series.length },
      { start: opts.fromTs, end: opts.toTs },
    ),
  };
}

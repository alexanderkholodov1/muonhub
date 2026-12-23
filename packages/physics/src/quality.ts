/**
 * Data-quality statistics of a stream over a range (spec 0095 FR7; B-M3-03).
 *
 * - dead-time %: Σdead / Σnominal over the minutes whose live time was measured (others are not
 *   guessed);
 * - coverage: stored minutes / minutes of the range;
 * - z-scores per bin against the range's own live-time-weighted mean rate, with the Poisson σ of
 *   each bin's expected count (exploratory; anomalies are defined at hour scale, §10);
 * - rolling mean and σ of the binned rate over a trailing window.
 */
import type { BinValue, MinuteCounts } from "./align.js";
import { provenance, type Provenance } from "./provenance.js";

export interface QualityStats {
  readonly minutes: number;
  readonly spanMinutes: number;
  readonly coverage: number;
  /** Minutes with a measured live time. */
  readonly measuredMinutes: number;
  /** Dead-time percent over the measured minutes; absent when none was measured. */
  readonly deadTimePercent?: number;
  readonly provenance: Provenance;
}

export function qualityStats(
  minutes: readonly MinuteCounts[],
  fromTs: number,
  toTs: number,
): QualityStats {
  if (!(toTs > fromTs)) throw new RangeError("toTs must be after fromTs");
  const span = Math.round((toTs - fromTs) / 60_000);
  const seen = new Set<number>();
  let measured = 0;
  let live = 0;
  for (const m of minutes) {
    if (m.ts < fromTs || m.ts >= toTs || seen.has(m.ts)) continue;
    seen.add(m.ts);
    if (m.liveMs !== undefined) {
      measured++;
      live += m.liveMs;
    }
  }
  const base = {
    minutes: seen.size,
    spanMinutes: span,
    coverage: span > 0 ? Math.min(1, seen.size / span) : 0,
    measuredMinutes: measured,
    provenance: provenance("qualityStats", {}, { start: fromTs, end: toTs }),
  };
  return measured === 0
    ? base
    : { ...base, deadTimePercent: (100 * (measured * 60_000 - live)) / (measured * 60_000) };
}

export interface ZScorePoint {
  readonly start: number;
  readonly z: number;
}

/** z = (N − E)/√E with E = mean rate · bin live time. */
export function binZScores(bins: readonly BinValue[]): {
  readonly meanRate?: number;
  readonly points: readonly ZScorePoint[];
  readonly maxAbs?: ZScorePoint;
  readonly provenance: Provenance;
} {
  let n = 0;
  let l = 0;
  for (const b of bins) {
    n += b.counts;
    l += b.liveS;
  }
  const prov = provenance("binZScores", { bins: bins.length });
  if (l === 0) return { points: [], provenance: prov };
  const meanRate = n / l;
  // A detector that counted nothing has a rate, 0, but no scatter around it.
  if (n === 0) return { meanRate, points: [], provenance: prov };
  const points = bins.flatMap((b) => {
    if (!(b.liveS > 0)) return [];
    const e = meanRate * b.liveS;
    return [{ start: b.start, z: (b.counts - e) / Math.sqrt(e) }];
  });
  let maxAbs: ZScorePoint | undefined;
  for (const p of points)
    if (maxAbs === undefined || Math.abs(p.z) > Math.abs(maxAbs.z)) maxAbs = p;
  return maxAbs === undefined
    ? { meanRate, points, provenance: prov }
    : { meanRate, points, maxAbs, provenance: prov };
}

export interface RollingStat {
  readonly start: number;
  readonly n: number;
  readonly mean?: number;
  readonly sd?: number;
}

/** Rolling mean and sample SD of the bin rates (ΣN/Σlive per bin) over a trailing time window. */
export function rollingStats(
  bins: readonly BinValue[],
  binMs: number,
  windowBins: number,
): RollingStat[] {
  if (!(windowBins >= 1)) throw new RangeError("windowBins must be ≥ 1");
  const out: RollingStat[] = [];
  let lo = 0;
  for (let i = 0; i < bins.length; i++) {
    const s = (bins[i] as BinValue).start;
    while ((bins[lo] as BinValue).start <= s - windowBins * binMs) lo++;
    const rates: number[] = [];
    for (let j = lo; j <= i; j++) {
      const b = bins[j] as BinValue;
      rates.push(b.counts / b.liveS);
    }
    const n = rates.length;
    const mean = rates.reduce((a, v) => a + v, 0) / n;
    if (n < 2) {
      out.push({ start: s, n, mean });
      continue;
    }
    const sd = Math.sqrt(rates.reduce((a, v) => a + (v - mean) * (v - mean), 0) / (n - 1));
    out.push({ start: s, n, mean, sd });
  }
  return out;
}

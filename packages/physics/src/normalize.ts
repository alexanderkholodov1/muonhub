/**
 * Normalizations for comparison (spec 0095 FR2). Every value keeps its raw count so uncertainties
 * stay Poisson: σ = value / √N for the per-time modes (the divisors are exact).
 *
 * - `rate`: ΣN / Σlive (s⁻¹), dead-time corrected where the live time was measured;
 * - `uncorrected`: ΣN / Σnominal (s⁻¹), no dead-time correction;
 * - `area`: rate / active area (s⁻¹·cm⁻²) — fair comparison of devices of different size;
 * - `baseline`: rate / the series' own live-time-weighted mean rate over the range (dimensionless,
 *   1 = baseline). The mean's own uncertainty (√ΣN_total, tiny) is not propagated.
 */
import type { BinValue } from "./align.js";
import { provenance, type Provenance } from "./provenance.js";

export type Normalization = "rate" | "uncorrected" | "area" | "baseline";

export interface NormalizedPoint {
  readonly start: number;
  readonly value: number;
  readonly sigma: number;
  /** Raw counts behind the value. */
  readonly counts: number;
  readonly uncorrected: boolean;
}

export interface NormalizeOptions {
  /** Active area (cm²), required for `area`. */
  readonly areaCm2?: number;
}

export interface NormalizedSeries {
  readonly mode: Normalization;
  readonly unit: string;
  readonly points: readonly NormalizedPoint[];
  readonly provenance: Provenance;
}

export const NORMALIZATION_UNITS: Readonly<Record<Normalization, string>> = {
  rate: "s⁻¹",
  uncorrected: "s⁻¹",
  area: "s⁻¹·cm⁻²",
  baseline: "relative to own mean",
};

export function normalizeSeries(
  bins: readonly BinValue[],
  mode: Normalization,
  opts: NormalizeOptions = {},
): NormalizedSeries {
  if (mode === "area" && !(opts.areaCm2 !== undefined && opts.areaCm2 > 0)) {
    throw new RangeError("area normalization needs a positive areaCm2");
  }
  let totalN = 0;
  let totalLive = 0;
  for (const b of bins) {
    totalN += b.counts;
    totalLive += b.liveS;
  }
  const baseline = totalLive > 0 ? totalN / totalLive : 0;
  const points: NormalizedPoint[] = [];
  for (const b of bins) {
    const seconds = mode === "uncorrected" ? b.nominalS : b.liveS;
    if (!(seconds > 0) || (mode === "baseline" && baseline === 0)) continue;
    // Value of one count in this bin; every divisor is exact, so σ = f·√N.
    let f = 1 / seconds;
    if (mode === "area") f /= opts.areaCm2 as number;
    if (mode === "baseline") f /= baseline;
    points.push({
      start: b.start,
      value: b.counts * f,
      // An empty bin gets the one-count scale (σ of N = 0 is not 0); its value stays 0 counts.
      sigma: Math.sqrt(Math.max(b.counts, 1)) * f,
      counts: b.counts,
      uncorrected: mode === "uncorrected" || b.uncorrected,
    });
  }
  return {
    mode,
    unit: NORMALIZATION_UNITS[mode],
    points,
    provenance: provenance("normalizeSeries", { mode, areaCm2: opts.areaCm2 ?? null, baseline }),
  };
}

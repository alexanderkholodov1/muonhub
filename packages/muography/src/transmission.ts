/**
 * Transmission, exposure and first-order opacity (spec 0096 FR8–FR10; backlog B-MU-05).
 *
 * T = (N_t / t_t) / (N_s / t_s) in matched bins of the same telescope (acceptance and efficiencies
 * cancel when they did not change between the runs; `skyToTargetModelRatio` corrects a known
 * difference of the expected open-sky rates, e.g. a different pointing).
 *
 * Interval (justification): conditional on the total N = N_t + N_s, N_t is binomial with
 * p = r·T / (1 + r·T), r = t_t / t_s. A Clopper–Pearson interval on p maps monotonically to
 * T = p / (1 − p) / r. It is exact (coverage ≥ cl), handles N_t = 0 (upper limit only) and N_s = 0
 * (lower limit only), and needs no nuisance parameter. Feldman–Cousins is a construction for a
 * Poisson signal over a known background, not the standard for a ratio of two Poisson rates.
 */
import type { BinQuadrature } from "./acceptance.js";
import type { DirectionPoint } from "./geometry.js";
import type { IntegralFluxTable } from "./flux.js";
import { minimumMomentum } from "./opacity.js";
import { clopperPearson, CL_1SIGMA, type Interval } from "./stats.js";

export interface TransmissionResult {
  readonly value: number | null;
  readonly interval: Interval;
  /** Large-count relative error √(1/N_t + 1/N_s), null when either count is 0. */
  readonly relativeErrorLargeCount: number | null;
  readonly nTarget: number;
  readonly nSky: number;
}

export function transmissionRatio(
  nTarget: number,
  liveTargetS: number,
  nSky: number,
  liveSkyS: number,
  options: { cl?: number; skyToTargetModelRatio?: number } = {},
): TransmissionResult {
  if (!(liveTargetS > 0 && liveSkyS > 0)) throw new RangeError("live times must be positive");
  const cl = options.cl ?? CL_1SIGMA;
  const k = options.skyToTargetModelRatio ?? 1;
  const r = liveTargetS / liveSkyS;
  const n = nTarget + nSky;
  const cp = clopperPearson(nTarget, n, cl);
  const toT = (p: number): number => (p >= 1 ? Infinity : p / (1 - p) / r / k);
  const value = nSky > 0 ? nTarget / liveTargetS / (nSky / liveSkyS) / k : null;
  return {
    value,
    interval: { lower: toT(cp.lower), upper: toT(cp.upper), cl },
    relativeErrorLargeCount: nTarget > 0 && nSky > 0 ? Math.sqrt(1 / nTarget + 1 / nSky) : null,
    nTarget,
    nSky,
  };
}

/** Opacity along a quadrature direction: a constant or a function of the point (planted maps). */
export type OpacityField = number | ((point: DirectionPoint) => number);

/**
 * Model transmission of a bin: Σ_q w_q Φ(> p(X_q + X_det)) / Σ_q w_q Φ(> p(X_det)).
 */
export function binModelTransmission(
  q: BinQuadrature,
  table: IntegralFluxTable,
  opacity: OpacityField,
  detectorOpacityGcm2: number,
): number {
  const p0 = minimumMomentum(detectorOpacityGcm2);
  let num = 0;
  let den = 0;
  for (const pt of q.points) {
    const x = typeof opacity === "number" ? opacity : opacity(pt);
    const open = table.above(p0, pt.cosZenith);
    den += pt.weight * open;
    num += pt.weight * table.above(minimumMomentum(x + detectorOpacityGcm2), pt.cosZenith);
  }
  return den > 0 ? num / den : 0;
}

export const OPACITY_SEARCH_MAX = 1e6;

export interface OpacityResult {
  /** Point estimate (g cm⁻², standard-rock equivalent); null when T has no point estimate. */
  readonly value: number | null;
  /** Interval mapped from the transmission interval (lower from the upper T). */
  readonly lower: number;
  readonly upper: number;
  readonly cl: number;
}

/** Invert the bin's model transmission for a single value (monotone decreasing in X). */
export function opacityForTransmission(
  q: BinQuadrature,
  table: IntegralFluxTable,
  transmission: number,
  detectorOpacityGcm2: number,
): number {
  if (transmission >= 1) return 0;
  if (!(transmission > 0)) return Infinity;
  let lo = Math.log(0.1);
  let hi = Math.log(OPACITY_SEARCH_MAX);
  if (binModelTransmission(q, table, OPACITY_SEARCH_MAX, detectorOpacityGcm2) > transmission)
    return Infinity;
  if (binModelTransmission(q, table, 0.1, detectorOpacityGcm2) < transmission) return 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (binModelTransmission(q, table, Math.exp(mid), detectorOpacityGcm2) > transmission) lo = mid;
    else hi = mid;
  }
  return Math.exp((lo + hi) / 2);
}

/** First-order opacity of a bin from its transmission result. */
export function invertOpacity(
  q: BinQuadrature,
  table: IntegralFluxTable,
  t: TransmissionResult,
  detectorOpacityGcm2: number,
): OpacityResult {
  return {
    value: t.value === null ? null : opacityForTransmission(q, table, t.value, detectorOpacityGcm2),
    lower: opacityForTransmission(q, table, t.interval.upper, detectorOpacityGcm2),
    upper: opacityForTransmission(q, table, t.interval.lower, detectorOpacityGcm2),
    cl: t.interval.cl,
  };
}

export interface RegionBinData {
  readonly quadrature: BinQuadrature;
  readonly nTarget: number;
  readonly nSky: number;
}

/**
 * Maximum-likelihood common opacity of a region of bins (conditional binomial likelihood of each
 * bin), with the interval where −2ΔlnL ≤ 1 (68.3 %). Scan on a log grid, then golden refinement.
 */
export function regionOpacity(
  bins: readonly RegionBinData[],
  liveTargetS: number,
  liveSkyS: number,
  table: IntegralFluxTable,
  detectorOpacityGcm2: number,
): { value: number; lower: number; upper: number } {
  const r = liveTargetS / liveSkyS;
  const nll = (x: number): number => {
    let s = 0;
    for (const b of bins) {
      const t = binModelTransmission(b.quadrature, table, x, detectorOpacityGcm2);
      const p = Math.min(1 - 1e-15, Math.max(1e-300, (r * t) / (1 + r * t)));
      s -= b.nTarget * Math.log(p) + b.nSky * Math.log(1 - p);
    }
    return s;
  };
  const grid = Array.from({ length: 121 }, (_, i) =>
    Math.exp(Math.log(1) + (i / 120) * Math.log(1e5)),
  );
  let best = 0;
  let bestVal = Infinity;
  const vals = grid.map((x) => nll(x));
  vals.forEach((v, i) => {
    if (v < bestVal) {
      bestVal = v;
      best = i;
    }
  });
  let lo = Math.log(grid[Math.max(0, best - 1)]!);
  let hi = Math.log(grid[Math.min(grid.length - 1, best + 1)]!);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 80; i++) {
    const a = hi - gr * (hi - lo);
    const b = lo + gr * (hi - lo);
    if (nll(Math.exp(a)) < nll(Math.exp(b))) hi = b;
    else lo = a;
  }
  const xHat = Math.exp((lo + hi) / 2);
  const nMin = nll(xHat);
  const cross = (from: number, to: number): number => {
    let a = Math.log(from);
    let b = Math.log(to);
    if (nll(to) - nMin < 0.5) return to;
    for (let i = 0; i < 80; i++) {
      const m = (a + b) / 2;
      if (nll(Math.exp(m)) - nMin < 0.5) a = m;
      else b = m;
    }
    return Math.exp((a + b) / 2);
  };
  return { value: xHat, lower: cross(xHat, 0.1), upper: cross(xHat, OPACITY_SEARCH_MAX) };
}

/**
 * Target live time (s) for a relative 1σ precision ε of T, given the bin's open-sky rate r_s (s⁻¹),
 * the expected transmission T and the open-sky live time t_s (Infinity = sky perfectly known):
 * ε² = 1/(r_s·T·t_t) + 1/(r_s·t_s)  ⇒  t_t = 1 / (r_s·T·(ε² − 1/(r_s·t_s))).
 * Returns Infinity when the open-sky exposure alone already exceeds the precision budget.
 */
export function exposureForPrecision(
  skyRatePerS: number,
  transmission: number,
  relativePrecision: number,
  skyLiveS = Infinity,
): number {
  if (!(skyRatePerS > 0 && transmission > 0 && relativePrecision > 0))
    throw new RangeError("rates, transmission and precision must be positive");
  const budget = relativePrecision ** 2 - 1 / (skyRatePerS * skyLiveS);
  if (!(budget > 0)) return Infinity;
  return 1 / (skyRatePerS * transmission * budget);
}

/**
 * Live time (s) to tell apart two opacities with transmissions T₁, T₂ at k σ when both directions
 * are measured for the same time (cf. Lesparre et al. 2010): (r₁ − r₂)·t ≥ k·√((r₁ + r₂)·t)
 * ⇒ t = k² (r₁ + r₂) / (r₁ − r₂)², with rᵢ = r_s·Tᵢ.
 */
export function exposureForContrast(
  skyRatePerS: number,
  transmission1: number,
  transmission2: number,
  k = 3,
): number {
  const r1 = skyRatePerS * transmission1;
  const r2 = skyRatePerS * transmission2;
  if (r1 === r2) return Infinity;
  return (k * k * (r1 + r2)) / ((r1 - r2) * (r1 - r2));
}

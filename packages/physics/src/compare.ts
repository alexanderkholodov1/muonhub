/**
 * Comparison statistics between two aligned series (spec 0095 FR3). Exploratory: a correlation is
 * never a prediction, and every function states what it assumes.
 *
 * - ratio and difference with uncertainties propagated from raw counts;
 * - Pearson and Spearman with the effective sample size of two autocorrelated series,
 *   n_eff = n·(1 − ρ₁ρ₂)/(1 + ρ₁ρ₂) (Bretherton et al. 1999, J. Climate 12, lag-1 ρ), and a
 *   two-sided p-value from Fisher's z = atanh(r)·√(n_eff − 3);
 * - lagged cross-correlation on the time grid (a missing bin is never filled);
 * - χ² compatibility of two series within Poisson, with a fitted global scale (dof = n − 1) or
 *   without (dof = n);
 * - Bland–Altman agreement; diurnal profile; rolling correlation.
 */
import type { MinuteCounts } from "./align.js";
import { lag1Autocorrelation, twoSidedTail } from "./math.js";
import type { NormalizedPoint } from "./normalize.js";
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";
import { chiSquareSurvival } from "./special.js";

export interface ValuePoint {
  readonly start: number;
  readonly value: number;
  readonly sigma: number;
}

function sameGrid(a: readonly NormalizedPoint[], b: readonly NormalizedPoint[]): void {
  if (a.length !== b.length) throw new RangeError("series must be aligned (same length)");
  for (let i = 0; i < a.length; i++) {
    if ((a[i] as NormalizedPoint).start !== (b[i] as NormalizedPoint).start) {
      throw new RangeError("series must be aligned (same bin starts)");
    }
  }
}

/**
 * A / B per bin: σ_R = R·√(1/N_A + 1/N_B) (the normalization divisors are exact). A bin where
 * either count is 0 has no ratio and is left out — never Infinity, never 0.
 */
export function ratioSeries(
  a: readonly NormalizedPoint[],
  b: readonly NormalizedPoint[],
): ValuePoint[] {
  sameGrid(a, b);
  const out: ValuePoint[] = [];
  for (let i = 0; i < a.length; i++) {
    const pa = a[i] as NormalizedPoint;
    const pb = b[i] as NormalizedPoint;
    if (pa.counts === 0 || pb.counts === 0) continue;
    const r = pa.value / pb.value;
    out.push({ start: pa.start, value: r, sigma: r * Math.sqrt(1 / pa.counts + 1 / pb.counts) });
  }
  return out;
}

/** A − B per bin: σ = √(σ_A² + σ_B²). */
export function differenceSeries(
  a: readonly NormalizedPoint[],
  b: readonly NormalizedPoint[],
): ValuePoint[] {
  sameGrid(a, b);
  return a.map((pa, i) => {
    const pb = b[i] as NormalizedPoint;
    return { start: pa.start, value: pa.value - pb.value, sigma: Math.hypot(pa.sigma, pb.sigma) };
  });
}

/** Pearson's r; undefined when a series is constant or shorter than 3. */
export function pearson(x: readonly number[], y: readonly number[]): number | undefined {
  if (x.length !== y.length) throw new RangeError("x and y must have the same length");
  const n = x.length;
  if (n < 3) return undefined;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i] as number;
    my += y[i] as number;
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (x[i] as number) - mx;
    const dy = (y[i] as number) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return undefined;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/** Ranks 1..n with ties given their average rank. */
export function ranks(values: readonly number[]): number[] {
  const idx = values.map((v, i) => ({ v, i })).sort((p, q) => p.v - q.v);
  const out = new Array<number>(values.length);
  let k = 0;
  while (k < idx.length) {
    let j = k;
    while (j + 1 < idx.length && (idx[j + 1] as { v: number }).v === (idx[k] as { v: number }).v)
      j++;
    const avg = (k + j) / 2 + 1;
    for (let m = k; m <= j; m++) out[(idx[m] as { i: number }).i] = avg;
    k = j + 1;
  }
  return out;
}

export function spearman(x: readonly number[], y: readonly number[]): number | undefined {
  return pearson(ranks(x), ranks(y));
}

export interface CorrelationResult {
  readonly status: ResultStatus;
  readonly method: "pearson" | "spearman";
  readonly r?: number;
  readonly n: number;
  /** Lag-1 autocorrelations of the two series. */
  readonly rho1?: number;
  readonly rho2?: number;
  readonly nEff?: number;
  /** Two-sided p-value for r = 0, using n_eff. */
  readonly pValue?: number;
  readonly provenance: Provenance;
}

/** Bretherton et al. (1999) effective sample size for the correlation of two AR(1)-like series. */
export function effectiveSampleSizePair(n: number, rho1: number, rho2: number): number {
  const p = rho1 * rho2;
  if (p >= 1) return 1;
  return Math.min(n, (n * (1 - p)) / (1 + p));
}

export function correlationTest(
  x: readonly number[],
  y: readonly number[],
  method: "pearson" | "spearman" = "pearson",
): CorrelationResult {
  const prov = provenance("correlationTest", { method, n: x.length });
  const r = method === "pearson" ? pearson(x, y) : spearman(x, y);
  if (r === undefined) return { status: "not-computable", method, n: x.length, provenance: prov };
  const rho1 = lag1Autocorrelation(x);
  const rho2 = lag1Autocorrelation(y);
  const nEff = effectiveSampleSizePair(x.length, rho1, rho2);
  const base = { method, r, n: x.length, rho1, rho2, nEff, provenance: prov };
  if (nEff <= 3) return { ...base, status: "not-computable" };
  if (Math.abs(r) === 1) return { ...base, status: "ok", pValue: 0 };
  const z = Math.atanh(r) * Math.sqrt(nEff - 3);
  return { ...base, status: "ok", pValue: twoSidedTail(Math.abs(z)) };
}

export interface LagCorrelation {
  readonly lag: number;
  readonly r?: number;
  readonly n: number;
}

/**
 * r(x(t), y(t + lag·binMs)) for lag in [−maxLag, maxLag]: pairs are matched by time on the bin
 * grid, so missing bins are skipped, never shifted over. A positive best lag means y follows x.
 */
export function crossCorrelation(
  starts: readonly number[],
  x: readonly number[],
  y: readonly number[],
  binMs: number,
  maxLag: number,
): { readonly lags: readonly LagCorrelation[]; readonly best?: LagCorrelation } {
  if (starts.length !== x.length || x.length !== y.length) {
    throw new RangeError("starts, x and y must have the same length");
  }
  const yAt = new Map<number, number>();
  starts.forEach((s, i) => yAt.set(s, y[i] as number));
  const lags: LagCorrelation[] = [];
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const xs: number[] = [];
    const ys: number[] = [];
    starts.forEach((s, i) => {
      const v = yAt.get(s + lag * binMs);
      if (v !== undefined) {
        xs.push(x[i] as number);
        ys.push(v);
      }
    });
    const r = pearson(xs, ys);
    lags.push(r === undefined ? { lag, n: xs.length } : { lag, r, n: xs.length });
  }
  let best: LagCorrelation | undefined;
  for (const l of lags) {
    if (l.r !== undefined && (best?.r === undefined || Math.abs(l.r) > Math.abs(best.r))) best = l;
  }
  return best === undefined ? { lags } : { lags, best };
}

export interface ChiSquareResult {
  readonly status: ResultStatus;
  readonly chi2?: number;
  readonly dof?: number;
  readonly pValue?: number;
  /** Fitted scale s in A ≈ s·B (1 when not fitted). */
  readonly scale?: number;
  readonly provenance: Provenance;
}

/**
 * Are A and B the same signal within Poisson errors? χ² = Σ (a − s·b)² / (σ_a² + s²σ_b²). With
 * `fitScale` (default), s is fitted by iterated weighted least squares and dof = n − 1: the test
 * asks whether the shapes agree. Without it, s = 1 and dof = n.
 */
export function chiSquareCompatibility(
  a: readonly NormalizedPoint[],
  b: readonly NormalizedPoint[],
  fitScale = true,
): ChiSquareResult {
  sameGrid(a, b);
  const prov = provenance("chiSquareCompatibility", { fitScale, n: a.length });
  const n = a.length;
  const dof = fitScale ? n - 1 : n;
  if (dof < 1) return { status: "not-computable", provenance: prov };
  let s = 1;
  if (fitScale) {
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < n; i++) {
      sa += (a[i] as NormalizedPoint).value;
      sb += (b[i] as NormalizedPoint).value;
    }
    if (sb <= 0) return { status: "not-computable", provenance: prov };
    s = sa / sb;
    for (let it = 0; it < 50; it++) {
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        const pa = a[i] as NormalizedPoint;
        const pb = b[i] as NormalizedPoint;
        const w = 1 / (pa.sigma * pa.sigma + s * s * pb.sigma * pb.sigma);
        num += w * pa.value * pb.value;
        den += w * pb.value * pb.value;
      }
      const next = num / den;
      if (Math.abs(next - s) < 1e-12 * Math.abs(s)) {
        s = next;
        break;
      }
      s = next;
    }
  }
  let chi2 = 0;
  for (let i = 0; i < n; i++) {
    const pa = a[i] as NormalizedPoint;
    const pb = b[i] as NormalizedPoint;
    const d = pa.value - s * pb.value;
    chi2 += (d * d) / (pa.sigma * pa.sigma + s * s * pb.sigma * pb.sigma);
  }
  return {
    status: "ok",
    chi2,
    dof,
    pValue: chiSquareSurvival(chi2, dof),
    scale: s,
    provenance: prov,
  };
}

export interface BlandAltmanResult {
  readonly status: ResultStatus;
  readonly points: readonly { readonly mean: number; readonly diff: number }[];
  readonly bias?: number;
  readonly sd?: number;
  readonly lower?: number;
  readonly upper?: number;
  readonly provenance: Provenance;
}

/** Bland–Altman: per bin (mean, A − B); bias = mean difference; limits = bias ± 1.96·SD. */
export function blandAltman(
  a: readonly NormalizedPoint[],
  b: readonly NormalizedPoint[],
): BlandAltmanResult {
  sameGrid(a, b);
  const prov = provenance("blandAltman", { n: a.length });
  const points = a.map((pa, i) => {
    const pb = b[i] as NormalizedPoint;
    return { mean: (pa.value + pb.value) / 2, diff: pa.value - pb.value };
  });
  if (points.length < 2) return { status: "not-computable", points, provenance: prov };
  let bias = 0;
  for (const p of points) bias += p.diff;
  bias /= points.length;
  let ss = 0;
  for (const p of points) ss += (p.diff - bias) * (p.diff - bias);
  const sd = Math.sqrt(ss / (points.length - 1));
  return {
    status: "ok",
    points,
    bias,
    sd,
    lower: bias - 1.96 * sd,
    upper: bias + 1.96 * sd,
    provenance: prov,
  };
}

export interface DiurnalBin {
  readonly hour: number;
  readonly counts: number;
  readonly liveS: number;
  readonly rate?: number;
  readonly sigma?: number;
  /** Rate relative to the whole range's mean rate. */
  readonly relative?: number;
  readonly relativeSigma?: number;
}

/**
 * Diurnal profile: 24 hour-of-day bins of ΣN / Σlive. `offsetMinutes` shifts UTC to the station's
 * fixed local time (e.g. −300 for UTC−5); 0 = UTC. Hours without data have no rate.
 */
export function diurnalProfile(
  minutes: readonly MinuteCounts[],
  offsetMinutes = 0,
): { readonly bins: readonly DiurnalBin[]; readonly provenance: Provenance } {
  const counts = new Array<number>(24).fill(0);
  const live = new Array<number>(24).fill(0);
  for (const m of minutes) {
    const local = m.ts + offsetMinutes * 60_000;
    const hour = (((Math.floor(local / 3_600_000) % 24) + 24) % 24) as number;
    counts[hour] = (counts[hour] as number) + m.n;
    live[hour] = (live[hour] as number) + (m.liveMs === undefined ? 60 : m.liveMs / 1000);
  }
  let tn = 0;
  let tl = 0;
  for (let h = 0; h < 24; h++) {
    tn += counts[h] as number;
    tl += live[h] as number;
  }
  const meanRate = tl > 0 ? tn / tl : 0;
  const bins: DiurnalBin[] = counts.map((n, hour) => {
    const l = live[hour] as number;
    if (l === 0) return { hour, counts: n, liveS: l };
    const rate = n / l;
    const sigma = Math.sqrt(Math.max(n, 1)) / l;
    return meanRate > 0
      ? {
          hour,
          counts: n,
          liveS: l,
          rate,
          sigma,
          relative: rate / meanRate,
          relativeSigma: sigma / meanRate,
        }
      : { hour, counts: n, liveS: l, rate, sigma };
  });
  return { bins, provenance: provenance("diurnalProfile", { offsetMinutes }) };
}

export interface RollingPoint {
  readonly start: number;
  readonly r?: number;
  readonly n: number;
}

/**
 * Pearson r over a trailing time window of `windowBins` bins ending at each bin; a window with
 * fewer than `minPoints` present bins has no r.
 */
export function rollingCorrelation(
  starts: readonly number[],
  x: readonly number[],
  y: readonly number[],
  binMs: number,
  windowBins: number,
  minPoints = 5,
): RollingPoint[] {
  if (starts.length !== x.length || x.length !== y.length) {
    throw new RangeError("starts, x and y must have the same length");
  }
  const out: RollingPoint[] = [];
  let lo = 0;
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i] as number;
    while ((starts[lo] as number) <= s - windowBins * binMs) lo++;
    const n = i - lo + 1;
    const r = n >= minPoints ? pearson(x.slice(lo, i + 1), y.slice(lo, i + 1)) : undefined;
    out.push(r === undefined ? { start: s, n } : { start: s, r, n });
  }
  return out;
}

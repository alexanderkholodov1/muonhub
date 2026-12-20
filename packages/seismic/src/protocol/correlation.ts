/**
 * Runs a frozen pre-registered exploratory correlation (spec 0097 FR7; B-SE-05).
 *
 *  1. Refuses an object whose hash no longer matches (`assertFrozen`).
 *  2. Bins the particle rate (counts over live time), the covariates and each seismic observable;
 *     bins below the coverage threshold are missing (never 0).
 *  3. Residualizes on pressure / temperature / NMDB by OLS (with standard errors and residual
 *     checks); unavailable covariates are dropped and listed as limitations.
 *  4. Computes the statistic for every trial of the family (observables × lags × windows).
 *  5. Builds the null of the family maximum |statistic| from joint autocorrelation-preserving
 *     surrogates of the seismic series (the same random phases, or the same blocks, for every
 *     observable, so their mutual dependence is kept while the association with the particle rate
 *     is broken). The family-wise p-value is (1 + #{max_s ≥ max_obs}) / (1 + M): every searched
 *     lag, feature and window is accounted for.
 *
 * The result is exploratory. It never says anything about future earthquakes.
 */
import {
  blockLengthRule,
  createSeededRng,
  pearsonCorrelation,
  surrogateGenerator,
  type SurrogateMethod,
} from "@muonhub/physics";
import type { SeismicMinuteLike } from "../systematics.js";
import { ols, type OlsResult } from "../regression.js";
import {
  assertFrozen,
  familySize,
  lagValues,
  observableLabel,
  type Covariate,
  type FrozenPreRegistration,
  type SeismicObservable,
} from "./preregistration.js";

export const HONESTY_NOTICE =
  "Exploratory analysis. An association between a seismic observable and the charged-particle rate at one station may be instrumental (vibration, tilt, temperature, power) and is neither a replication of the reported global result nor a forecast of earthquakes. The test accounts for autocorrelation and for every searched lag, feature and window of the pre-registered family, and nothing else: any analysis chosen after seeing this result is a new trial.";

/** A particle-rate minute (structurally the v2 `MinuteRecord`). */
export interface ParticleMinuteLike {
  readonly ts: number;
  readonly n: number;
  readonly liveMs?: number | undefined;
  readonly pressureHpa?: number | undefined;
  readonly temperatureC?: number | undefined;
}

export interface ReferencePoint {
  readonly ts: number;
  readonly value: number;
}

export interface CorrelationInput {
  readonly particle: readonly ParticleMinuteLike[];
  readonly seismic: readonly SeismicMinuteLike[];
  /** Optional reference series (e.g. an NMDB station, counts/s) at any cadence ≤ the bin. */
  readonly nmdb?: readonly ReferencePoint[];
}

export interface BinnedSeries {
  readonly binStarts: number[];
  /** Counts per minute over live time; NaN where the bin is below coverage. */
  readonly particleRate: number[];
  readonly covariates: Record<Covariate, number[]>;
  /** One series per observable, in protocol order; NaN where below coverage. */
  readonly seismic: number[][];
  /** True when at least one used particle minute had no live time (nominal 60 s used). */
  readonly nominalLiveTime: boolean;
}

export interface Trial {
  readonly observable: string;
  readonly lagBins: number;
  readonly window: number;
  /** NaN when not computable (fewer than minPairs pairs). */
  readonly statistic: number;
  readonly pairs: number;
}

export interface CorrelationResult {
  readonly protocolHash: string;
  readonly familySize: number;
  readonly computableTrials: number;
  readonly best: Trial | null;
  /** Family-wise p-value of the best trial (max-statistic null); NaN when nothing is computable. */
  readonly familyPValue: number;
  /** Family maximum |statistic| of each surrogate. */
  readonly nullDistribution: number[];
  readonly nullMethod: SurrogateMethod;
  readonly alpha: number;
  /** True when familyPValue ≤ α — an exploratory signal to investigate, not a discovery. */
  readonly belowAlpha: boolean;
  readonly trials: Trial[];
  readonly regression: { readonly particle: OlsResult; readonly seismic: OlsResult[] };
  readonly usedCovariates: Covariate[];
  readonly bins: { readonly total: number; readonly particle: number; readonly seismic: number[] };
  readonly limitations: string[];
  readonly notice: string;
}

function binIndex(ts: number, from: number, binMs: number): number {
  return Math.floor((ts - from) / binMs);
}

function featureValue(m: SeismicMinuteLike, o: SeismicObservable): number | undefined {
  if (o.channel === "sum") {
    let total = 0;
    for (const c of m.channels) {
      const v = c[o.feature];
      if (v === undefined) return undefined;
      total += v;
    }
    return m.channels.length > 0 ? total : undefined;
  }
  return m.channels.find((c) => c.channel === o.channel)?.[o.feature];
}

/** Step 2: bins the inputs over the protocol span. */
export function binInputs(frozen: FrozenPreRegistration, input: CorrelationInput): BinnedSeries {
  const p = frozen.protocol;
  const binMs = p.aggregation.binMinutes * 60_000;
  const from = p.span.fromTs;
  const nBins = Math.floor((p.span.toTs - from) / binMs);
  const need = p.aggregation.minCoverage * p.aggregation.binMinutes;
  const make = () => Array.from({ length: nBins }, () => 0);
  const counts = make();
  const live = make();
  const minutes = make();
  let nominalLiveTime = false;
  const sums: Record<"pressure" | "temperature" | "nmdb", { s: number[]; c: number[] }> = {
    pressure: { s: make(), c: make() },
    temperature: { s: make(), c: make() },
    nmdb: { s: make(), c: make() },
  };
  const inside = (ts: number) => ts >= from && ts < from + nBins * binMs;
  for (const m of input.particle) {
    if (!inside(m.ts)) continue;
    const b = binIndex(m.ts, from, binMs);
    counts[b] = (counts[b] as number) + m.n;
    if (m.liveMs === undefined) nominalLiveTime = true;
    live[b] = (live[b] as number) + (m.liveMs ?? 60_000);
    minutes[b] = (minutes[b] as number) + 1;
    if (m.pressureHpa !== undefined) {
      sums.pressure.s[b] = (sums.pressure.s[b] as number) + m.pressureHpa;
      sums.pressure.c[b] = (sums.pressure.c[b] as number) + 1;
    }
    if (m.temperatureC !== undefined) {
      sums.temperature.s[b] = (sums.temperature.s[b] as number) + m.temperatureC;
      sums.temperature.c[b] = (sums.temperature.c[b] as number) + 1;
    }
  }
  for (const r of input.nmdb ?? []) {
    if (!inside(r.ts) || !Number.isFinite(r.value)) continue;
    const b = binIndex(r.ts, from, binMs);
    sums.nmdb.s[b] = (sums.nmdb.s[b] as number) + r.value;
    sums.nmdb.c[b] = (sums.nmdb.c[b] as number) + 1;
  }
  const particleRate = counts.map((n, b) =>
    (minutes[b] as number) >= need ? (n / (live[b] as number)) * 60_000 : Number.NaN,
  );
  const mean = (k: "pressure" | "temperature" | "nmdb") =>
    sums[k].s.map((s, b) =>
      (sums[k].c[b] as number) > 0 ? s / (sums[k].c[b] as number) : Number.NaN,
    );
  const seismic = p.observables.seismic.map((o) => {
    const s = make();
    const c = make();
    for (const m of input.seismic) {
      if (!inside(m.ts)) continue;
      const v = featureValue(m, o);
      if (v === undefined) continue;
      const b = binIndex(m.ts, from, binMs);
      s[b] = (s[b] as number) + v;
      c[b] = (c[b] as number) + 1;
    }
    return s.map((v, b) => ((c[b] as number) >= need ? v / (c[b] as number) : Number.NaN));
  });
  return {
    binStarts: Array.from({ length: nBins }, (_, b) => from + b * binMs),
    particleRate,
    covariates: {
      pressure: mean("pressure"),
      temperature: mean("temperature"),
      nmdb: mean("nmdb"),
    },
    seismic,
    nominalLiveTime,
  };
}

function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(v.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (
      j + 1 < idx.length &&
      (idx[j + 1] as readonly [number, number])[0] === (idx[i] as readonly [number, number])[0]
    )
      j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[(idx[k] as readonly [number, number])[1]] = avg;
    i = j + 1;
  }
  return r;
}

/** Statistic of particle[t] against seismic[t − lag] for t in [i0, i1), over finite pairs. */
export function laggedStatistic(
  particle: readonly number[],
  seismic: readonly number[],
  lag: number,
  i0: number,
  i1: number,
  statistic: "pearson" | "spearman",
  minPairs: number,
): { value: number; pairs: number } {
  const x: number[] = [];
  const y: number[] = [];
  for (let t = i0; t < i1; t++) {
    const s = t - lag;
    if (s < 0 || s >= seismic.length) continue;
    const a = particle[t] as number;
    const b = seismic[s] as number;
    if (Number.isFinite(a) && Number.isFinite(b)) {
      x.push(a);
      y.push(b);
    }
  }
  if (x.length < minPairs) return { value: Number.NaN, pairs: x.length };
  const value =
    statistic === "pearson" ? pearsonCorrelation(x, y) : pearsonCorrelation(ranks(x), ranks(y));
  return { value, pairs: x.length };
}

interface Family {
  trials: Trial[];
  max: number;
  best: Trial | null;
}

function evaluateFamily(
  frozen: FrozenPreRegistration,
  particle: readonly number[],
  seismic: readonly (readonly number[])[],
  keepTrials: boolean,
): Family {
  const p = frozen.protocol;
  const n = particle.length;
  const lags = lagValues(p);
  const trials: Trial[] = [];
  let max = Number.NEGATIVE_INFINITY;
  let best: Trial | null = null;
  p.windows.forEach((w, wi) => {
    const i0 = Math.floor(w.fromFraction * n);
    const i1 = Math.ceil(w.toFraction * n);
    p.observables.seismic.forEach((o, oi) => {
      for (const lag of lags) {
        const r = laggedStatistic(
          particle,
          seismic[oi] as number[],
          lag,
          i0,
          i1,
          p.statistic,
          p.minPairs,
        );
        const trial: Trial = {
          observable: observableLabel(o),
          lagBins: lag,
          window: wi,
          statistic: r.value,
          pairs: r.pairs,
        };
        if (keepTrials) trials.push(trial);
        if (Number.isFinite(r.value) && Math.abs(r.value) > max) {
          max = Math.abs(r.value);
          best = trial;
        }
      }
    });
  });
  return { trials, max, best };
}

function fillMean(v: readonly number[]): number[] {
  const finite = v.filter(Number.isFinite);
  const m = finite.length > 0 ? finite.reduce((a, b) => a + b, 0) / finite.length : 0;
  return v.map((x) => (Number.isFinite(x) ? x : m));
}

/** Steps 1–5. */
export function runExploratoryCorrelation(
  frozen: FrozenPreRegistration,
  input: CorrelationInput,
): CorrelationResult {
  assertFrozen(frozen);
  const p = frozen.protocol;
  const limitations: string[] = [];
  const binned = binInputs(frozen, input);
  if (binned.nominalLiveTime) {
    limitations.push(
      "Some particle minutes have no measured live time: their rate is not dead-time corrected.",
    );
  }
  const used: Covariate[] = [];
  for (const c of p.nuisance.covariates) {
    if (binned.covariates[c].some(Number.isFinite)) used.push(c);
    else
      limitations.push(
        `Covariate "${c}" was pre-registered but is unavailable over the span; not modelled.`,
      );
  }
  if (!p.nuisance.covariates.includes("nmdb")) {
    limitations.push(
      "No neutron-monitor reference: solar and heliospheric variability is not modelled.",
    );
  } else if (used.includes("nmdb")) {
    limitations.push(
      "The NMDB reference has a different particle and energy response; regressing on it is approximate.",
    );
  }
  const cov = Object.fromEntries(used.map((c) => [c, binned.covariates[c]]));
  const particleFit = ols(binned.particleRate, cov);
  const particle = used.length === 0 ? binned.particleRate : particleFit.residuals;
  if (used.length > 0 && particleFit.status !== "ok") {
    limitations.push(
      "The covariate regression of the particle rate was not computable (too few complete bins).",
    );
  }
  const seismicFits = binned.seismic.map((s) => ols(s, cov));
  const seismic =
    p.nuisance.residualize === "both" && used.length > 0
      ? seismicFits.map((f) => f.residuals)
      : binned.seismic;

  const observed = evaluateFamily(frozen, particle, seismic, true);
  const computable = observed.trials.filter((t) => Number.isFinite(t.statistic)).length;
  const filled = seismic.map(fillMean);
  const blockLength =
    p.null.blockLength === "rule"
      ? Math.max(...filled.map((s) => (s.length >= 2 ? blockLengthRule(s) : 1)))
      : p.null.blockLength;
  const method: SurrogateMethod =
    p.null.method === "phase" ? { kind: "phase" } : { kind: "block-bootstrap", blockLength };
  const nullDistribution: number[] = [];
  let pValue = Number.NaN;
  const nBins = binned.binStarts.length;
  if (computable > 0 && nBins >= 3) {
    const generators = filled.map((s) => surrogateGenerator(s, method));
    const master = createSeededRng(p.null.seed);
    let extreme = 0;
    for (let s = 0; s < p.null.surrogates; s++) {
      const seed = Math.floor(master() * 4294967296);
      const surrogate = generators.map((g, i) => {
        const draw = g(createSeededRng(seed));
        const mask = seismic[i] as number[];
        return draw.map((v, t) => (Number.isFinite(mask[t]) ? v : Number.NaN));
      });
      const f = evaluateFamily(frozen, particle, surrogate, false);
      const v = Number.isFinite(f.max) ? f.max : 0;
      nullDistribution.push(v);
      if (v >= observed.max) extreme += 1;
    }
    pValue = (1 + extreme) / (1 + p.null.surrogates);
  } else {
    limitations.push("No trial had enough pairs: no statistic was computed.");
  }
  const spanDays = (p.span.toTs - p.span.fromTs) / 86_400_000;
  if (spanDays < 30) {
    limitations.push(
      `The span (${spanDays.toFixed(1)} days) is short against the ~15-day lag of the reported global association; it cannot test that claim.`,
    );
  }
  limitations.push(
    "One station: a local association cannot separate a seismic cause from instrumental or environmental ones.",
  );
  limitations.push(
    "The seismic sensor's response is unknown: features are in counts, not ground motion units.",
  );
  return {
    protocolHash: frozen.hash,
    familySize: familySize(p),
    computableTrials: computable,
    best: observed.best,
    familyPValue: pValue,
    nullDistribution,
    nullMethod: method,
    alpha: p.alpha,
    belowAlpha: Number.isFinite(pValue) && pValue <= p.alpha,
    trials: observed.trials,
    regression: { particle: particleFit, seismic: seismicFits },
    usedCovariates: used,
    bins: {
      total: nBins,
      particle: binned.particleRate.filter(Number.isFinite).length,
      seismic: binned.seismic.map((s) => s.filter(Number.isFinite).length),
    },
    limitations,
    notice: HONESTY_NOTICE,
  };
}

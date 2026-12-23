/**
 * Acceptance-folded expected counts and the open-sky comparison (spec 0096 FR7; backlog B-MU-04).
 *
 * Expected rate of a bin: R = ε_sum · Σ_q w_q · Φ(> p₀, cosθ_q), with ε_sum the efficiency-weighted
 * number of pixel pairs, w_q the geometric quadrature weights of one pair, and p₀ the momentum
 * needed to cross the detector's own material. The cos²θ intensity is a reference only, never the
 * expected raw-count histogram.
 *
 * Comparison statistic (declared before any data are inspected): Poisson deviance
 * D = 2 Σ [μᵢ − nᵢ + nᵢ ln(nᵢ/μᵢ)] with μᵢ = a·mᵢ and the normalization a fitted (â = Σn / Σm),
 * compared with χ² of (bins − 1) degrees of freedom. The fitted â is reported with its counting
 * error and compared separately with the model normalization uncertainty: a detector that counts
 * a tenth of what it should has the right shape and a good p-value.
 */
import {
  allBinQuadratures,
  binDirection,
  pairEfficiencySum,
  type BinDirection,
  type BinQuadrature,
  type ChannelEfficiencies,
} from "./acceptance.js";
import {
  FLUX_MODEL_ID,
  FLUX_MODEL_VERSION,
  MODEL_NORMALIZATION_UNCERTAINTY,
  type IntegralFluxTable,
} from "./flux.js";
import type { TelescopeGeometry } from "./geometry.js";
import { minimumMomentum } from "./opacity.js";
import { chiSquareSurvival } from "./stats.js";

/** Declared default opacity of the detector's own material (scintillators, housing), g cm⁻². */
export const DEFAULT_DETECTOR_OPACITY = 10;

export interface ExpectedBin {
  readonly index: number;
  readonly di: number;
  readonly dj: number;
  /** Geometric étendue of the bin (cm² sr), efficiencies 1. */
  readonly etendue: number;
  /** Efficiency-weighted pair sum used in the folding. */
  readonly efficiencySum: number;
  /** Expected open-sky rate (s⁻¹). */
  readonly rate: number;
  readonly direction: BinDirection;
}

export interface FoldOptions {
  readonly detectorOpacityGcm2?: number;
  readonly efficiencies?: ChannelEfficiencies;
  readonly order?: number;
  /** Precomputed quadratures (speeds up repeated folds). */
  readonly quadratures?: readonly BinQuadrature[];
}

export interface FoldResult {
  readonly bins: readonly ExpectedBin[];
  readonly totalRate: number;
  readonly params: {
    readonly fluxModel: string;
    readonly fluxModelVersion: number;
    readonly altitudeM: number;
    readonly detectorOpacityGcm2: number;
    readonly pMinGeV: number;
  };
}

/** Acceptance-folded open-sky rates per bin. */
export function foldOpenSky(
  g: TelescopeGeometry,
  table: IntegralFluxTable,
  options: FoldOptions = {},
): FoldResult {
  const xDet = options.detectorOpacityGcm2 ?? DEFAULT_DETECTOR_OPACITY;
  const p0 = minimumMomentum(xDet);
  const quads = options.quadratures ?? allBinQuadratures(g, options.order ?? 8);
  const bins = quads.map((q) => {
    const intensity = (cos: number): number => table.above(p0, cos);
    let perPair = 0;
    for (const p of q.points) perPair += p.weight * intensity(p.cosZenith);
    const efficiencySum = pairEfficiencySum(g, q.bin, options.efficiencies);
    return {
      index: q.bin.index,
      di: q.bin.di,
      dj: q.bin.dj,
      etendue: q.etendue,
      efficiencySum,
      rate: perPair * efficiencySum,
      direction: binDirection(q, (p) => intensity(p.cosZenith)),
    };
  });
  return {
    bins,
    totalRate: bins.reduce((s, b) => s + b.rate, 0),
    params: {
      fluxModel: FLUX_MODEL_ID,
      fluxModelVersion: FLUX_MODEL_VERSION,
      altitudeM: table.site.altitudeM,
      detectorOpacityGcm2: xDet,
      pMinGeV: p0,
    },
  };
}

export interface OpenSkyComparison {
  /** `no-tracks`: nothing was counted, so nothing about the shape can be said. */
  readonly status: "ok" | "no-tracks";
  /** Fitted normalization â = Σn / Σm and its counting error √(Σn)/Σm. */
  readonly normalization: number;
  readonly normalizationError: number;
  /** (â − 1) over the counting error and the model's own normalization uncertainty. */
  readonly normalizationPull: number;
  readonly deviance: number;
  readonly ndf: number;
  /** Of the shape only; null without tracks. */
  readonly pValue: number | null;
  /** Per-bin Pearson pulls (n − âm)/√(âm), null where âm = 0. */
  readonly pulls: readonly (number | null)[];
  readonly bins: number;
}

/**
 * Compare observed counts with expected counts (same live time) per bin. Bins whose expected
 * count is 0 are excluded (they carry no information) — or absent (null) observations.
 */
export function compareOpenSky(
  observed: readonly (number | null)[],
  expected: readonly number[],
): OpenSkyComparison {
  if (observed.length !== expected.length) throw new RangeError("length mismatch");
  let sn = 0;
  let sm = 0;
  const used: number[] = [];
  observed.forEach((n, i) => {
    const m = expected[i]!;
    if (n === null || !(m > 0)) return;
    sn += n;
    sm += m;
    used.push(i);
  });
  if (used.length < 2 || sm <= 0) throw new RangeError("need at least two bins with expectation");
  const a = sn / sm;
  let dev = 0;
  const pulls: (number | null)[] = observed.map(() => null);
  for (const i of used) {
    const n = observed[i]!;
    const mu = a * expected[i]!;
    dev += 2 * (mu - n + (n > 0 ? n * Math.log(n / mu) : 0));
    if (mu > 0) pulls[i] = (n - mu) / Math.sqrt(mu);
  }
  const ndf = used.length - 1;
  const normalizationError = Math.sqrt(Math.max(1, sn)) / sm;
  return {
    status: sn > 0 ? "ok" : "no-tracks",
    normalization: a,
    normalizationError,
    normalizationPull: (a - 1) / Math.hypot(normalizationError, MODEL_NORMALIZATION_UNCERTAINTY),
    deviance: dev,
    ndf,
    pValue: sn > 0 ? chiSquareSurvival(dev, ndf) : null,
    pulls,
    bins: used.length,
  };
}

/**
 * Feasibility study (spec 0096 FR12; backlog B-MU-01): what a telescope can see of a target.
 *
 * For each direction bin: open-sky rate (acceptance-folded flux), angular resolution (RMS spread of
 * the directions inside the bin), expected transmission through the candidate target, and the
 * target live time to reach a declared relative precision on T or a k σ contrast. Candidate targets
 * are ranked by the exposure they need. EcoMug/PUMAS cross-checks run offline
 * (`tools/muography-offline`).
 */
import { allBinQuadratures, type BinQuadrature, type ChannelEfficiencies } from "./acceptance.js";
import { pairwiseAccidentalRate } from "./accidentals.js";
import { DEFAULT_DETECTOR_OPACITY, foldOpenSky } from "./expected.js";
import type { IntegralFluxTable } from "./flux.js";
import { localToWorld, type TelescopeGeometry } from "./geometry.js";
import { minimumMomentum } from "./opacity.js";
import { gaussLegendre } from "./stats.js";
import {
  binModelTransmission,
  exposureForContrast,
  exposureForPrecision,
  type OpacityField,
} from "./transmission.js";

export interface FeasibilityInput {
  readonly geometry: TelescopeGeometry;
  readonly table: IntegralFluxTable;
  readonly target: OpacityField;
  /** Relative 1σ precision wanted on T in each bin (e.g. 0.1). */
  readonly relativePrecision: number;
  /** Optional contrast: a second opacity to tell apart at `contrastSigma` σ. */
  readonly contrastOpacity?: OpacityField;
  readonly contrastSigma?: number;
  readonly detectorOpacityGcm2?: number;
  readonly efficiencies?: ChannelEfficiencies;
  /** Per-station XY singles rate (s⁻¹) for the accidental estimate; default: from the fold. */
  readonly stationSinglesPerS?: readonly number[];
  readonly windowUs?: number;
  /** Tick of the instrument's clock (µs). Default 1, as the assumed format prints whole µs. */
  readonly clockUs?: number;
}

export interface FeasibilityBin {
  readonly index: number;
  readonly di: number;
  readonly dj: number;
  readonly zenithDeg: number;
  readonly azimuthDeg: number;
  readonly resolutionDeg: number;
  readonly openSkyRatePerS: number;
  readonly transmission: number;
  readonly targetRatePerS: number;
  /** Target live time (s) for the declared precision, open sky perfectly known. */
  readonly exposureS: number;
  readonly contrastExposureS: number | null;
}

export interface FeasibilityReport {
  readonly bins: readonly FeasibilityBin[];
  readonly totalOpenSkyRatePerS: number;
  readonly totalTargetRatePerS: number;
  /** Median over bins with a finite exposure. */
  readonly medianExposureS: number;
  /** Bins with rate > 0, sorted by exposure (shortest first). */
  readonly bestBins: readonly number[];
  readonly accidentalRatePerS: number;
  readonly params: Record<string, number | string>;
}

export function feasibility(
  input: FeasibilityInput,
  quads?: readonly BinQuadrature[],
): FeasibilityReport {
  const g = input.geometry;
  const xDet = input.detectorOpacityGcm2 ?? DEFAULT_DETECTOR_OPACITY;
  const q = quads ?? allBinQuadratures(g, 6);
  const fold = foldOpenSky(g, input.table, {
    detectorOpacityGcm2: xDet,
    quadratures: q,
    ...(input.efficiencies !== undefined ? { efficiencies: input.efficiencies } : {}),
  });
  const k = input.contrastSigma ?? 3;
  const bins = fold.bins.map((b, idx) => {
    const t = binModelTransmission(q[idx]!, input.table, input.target, xDet);
    const tc =
      input.contrastOpacity !== undefined
        ? binModelTransmission(q[idx]!, input.table, input.contrastOpacity, xDet)
        : null;
    const exposureS =
      b.rate > 0 && t !== null && t > 0
        ? exposureForPrecision(b.rate, t, input.relativePrecision)
        : Infinity;
    return {
      index: b.index,
      di: b.di,
      dj: b.dj,
      zenithDeg: b.direction.zenithDeg,
      azimuthDeg: b.direction.azimuthDeg,
      resolutionDeg: b.direction.spreadDeg,
      openSkyRatePerS: b.rate,
      transmission: t ?? 0,
      targetRatePerS: b.rate * (t ?? 0),
      exposureS,
      contrastExposureS:
        t === null || tc === null || b.rate <= 0 ? null : exposureForContrast(b.rate, t, tc, k),
    };
  });
  const finite = bins
    .map((b) => b.exposureS)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const median = finite.length === 0 ? Infinity : finite[Math.floor(finite.length / 2)]!;
  // Station singles: by default the muon rate through one station's area (no noise, lower bound).
  const singlesDefault = stationMuonRate(g, input.table, minimumMomentum(xDet));
  const singles = input.stationSinglesPerS ?? g.stationZCm.map(() => singlesDefault);
  const win = input.windowUs ?? 1;
  const acc = pairwiseAccidentalRate(
    win,
    singles[0]!,
    singles[singles.length - 1]!,
    1,
    input.clockUs ?? 1,
  ).rate;
  return {
    bins,
    totalOpenSkyRatePerS: fold.totalRate,
    totalTargetRatePerS: bins.reduce((s, b) => s + b.targetRatePerS, 0),
    medianExposureS: median,
    bestBins: bins
      .filter((b) => b.openSkyRatePerS > 0)
      .sort((a, b) => a.exposureS - b.exposureS)
      .map((b) => b.index),
    accidentalRatePerS: acc,
    params: {
      fluxModel: fold.params.fluxModel,
      altitudeM: fold.params.altitudeM,
      detectorOpacityGcm2: xDet,
      relativePrecision: input.relativePrecision,
      contrastSigma: k,
      windowUs: win,
    },
  };
}

export interface CandidateTarget {
  readonly name: string;
  readonly opacity: OpacityField;
}

/** Rank candidate targets by the median exposure they need (shortest first). */
export function rankTargets(
  base: Omit<FeasibilityInput, "target">,
  candidates: readonly CandidateTarget[],
): { name: string; medianExposureS: number; meanTransmission: number }[] {
  const q = allBinQuadratures(base.geometry, 6);
  return candidates
    .map((c) => {
      const r = feasibility({ ...base, target: c.opacity }, q);
      const used = r.bins.filter((b) => b.openSkyRatePerS > 0);
      return {
        name: c.name,
        medianExposureS: r.medianExposureS,
        meanTransmission: used.reduce((s, b) => s + b.transmission, 0) / Math.max(1, used.length),
      };
    })
    .sort((a, b) => a.medianExposureS - b.medianExposureS);
}

/**
 * Muon rate (s⁻¹) through one station's full area A from the whole local hemisphere:
 * A · ∫ Φ(> p₀, θ_world) cosα dΩ (Gauss–Legendre in cosα, uniform in φ).
 */
export function stationMuonRate(
  g: TelescopeGeometry,
  table: IntegralFluxTable,
  p0GeV: number,
): number {
  const area = g.nx * g.pitchCm * g.ny * g.pitchCm;
  const { nodes, weights } = gaussLegendre(24);
  const nPhi = 72;
  let s = 0;
  for (let k = 0; k < nodes.length; k++) {
    const c = (nodes[k]! + 1) / 2;
    const sa = Math.sqrt(1 - c * c);
    let ring = 0;
    for (let m = 0; m < nPhi; m++) {
      const ph = ((m + 0.5) / nPhi) * 2 * Math.PI;
      const w = localToWorld(g.pointing, [sa * Math.cos(ph), sa * Math.sin(ph), c]);
      ring += table.above(p0GeV, w[2]);
    }
    s += (weights[k]! / 2) * c * ring * ((2 * Math.PI) / nPhi);
  }
  return area * s;
}

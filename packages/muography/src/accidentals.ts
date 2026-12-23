/**
 * Accidental (random) track background (spec 0096 FR11).
 *
 * Pairwise estimate: two uncorrelated stations with singles rates R₁, R₂ give random coincidences
 * at 2·τc·R₁·R₂ (τc = coincidence half-window, i.e. |t₁ − t₂| ≤ τc). It is an upper-side estimate
 * for accidental **tracks**, since a random pair still has to pass the pattern selection.
 * Validation: the time-offset method — the front station is shifted by offsets ≫ τc; the tracks
 * that survive are accidental by construction.
 */
import {
  buildEvents,
  shiftStation,
  tallyEvents,
  type Hit,
  type ReconstructionConfig,
} from "./events.js";
import type { TelescopeGeometry } from "./geometry.js";

const checkRun = (windowUs: number, liveS: number, resolutionUs: number): void => {
  if (!(liveS > 0)) throw new RangeError("live time must be positive");
  if (!(windowUs >= 0 && resolutionUs >= 0)) throw new RangeError("times must not be negative");
};

/** Whole clock ticks in the window. */
const ticks = (windowUs: number, resolutionUs: number): number =>
  Math.floor(windowUs / resolutionUs + 1e-9);

/**
 * 2·τc·R₁·R₂ (s⁻¹) with τc in µs and rates in s⁻¹, and its error from the singles counts (of one
 * event where none was seen). A clock that counts whole ticks of `resolutionUs` accepts 2m + 1 of
 * them for a window of m ticks: with 1 µs ticks a window of 1 µs is 3 µs wide, not 2.
 */
export function pairwiseAccidentalRate(
  windowUs: number,
  singles1: number,
  singles2: number,
  liveS: number,
  resolutionUs = 0,
): { rate: number; error: number } {
  checkRun(windowUs, liveS, resolutionUs);
  const widthUs =
    resolutionUs > 0 ? (2 * ticks(windowUs, resolutionUs) + 1) * resolutionUs : 2 * windowUs;
  const k = (widthUs * 1e-6) / (liveS * liveS);
  const n1 = Math.max(1, singles1);
  const n2 = Math.max(1, singles2);
  return { rate: k * singles1 * singles2, error: k * Math.sqrt(n1 * n2 * (n1 + n2)) };
}

export interface OffsetEstimate {
  /** Accepted tracks summed over all offsets. */
  readonly tracks: number;
  readonly offsets: readonly number[];
  /** Mean accidental tracks per (unshifted) run and its Poisson error. */
  readonly perRun: number;
  readonly perRunError: number;
}

/** Time-offset estimate: tracks of the front station shifted by each offset (≫ τc). */
export function timeOffsetAccidentals(
  g: TelescopeGeometry,
  hits: readonly Hit[],
  cfg: ReconstructionConfig,
  offsetsUs: readonly number[],
): OffsetEstimate {
  if (offsetsUs.length === 0) throw new RangeError("at least one offset is needed");
  const front = g.stationZCm.length - 1;
  let tracks = 0;
  for (const off of offsetsUs) {
    if (Math.abs(off) <= cfg.windowUs * 10)
      throw new RangeError(`offset ${off} µs is not ≫ the window ${cfg.windowUs} µs`);
    tracks += tallyEvents(g, buildEvents(g, shiftStation(g, hits, front, off), cfg)).track;
  }
  const k = offsetsUs.length;
  return {
    tracks,
    offsets: offsetsUs,
    perRun: tracks / k,
    perRunError: Math.sqrt(Math.max(1, tracks)) / k,
  };
}

/**
 * Accidental rate of independent hit streams that must **all** appear in one start-anchored
 * window τ (e.g. the X and Y planes of every station: 4 streams for two stations):
 *   R_acc = Σᵢ Rᵢ · Πⱼ≠ᵢ (1 − e^(−Rⱼ τ))  ≈ n · τⁿ⁻¹ · Π R  for equal small rates.
 * When the station singles are themselves random X·Y coincidences (noise-dominated), this is the
 * correct estimate and the pairwise 2·τ·R₁·R₂ overestimates by a factor 2 for two stations
 * (2τ·(2τR²)² = 8τ³R⁴ against 4τ³R⁴). With true station hits (muons) the pairwise form holds.
 * With a clock of whole ticks δ the window covers m + 1 ticks, the first of which holds a hit:
 *   R_acc = [Πⱼ (1 − e^(−Rⱼ (m+1) δ)) − Πⱼ (1 − e^(−Rⱼ m δ))] / δ.
 */
export function streamAccidentalRate(
  windowUs: number,
  counts: readonly number[],
  liveS: number,
  resolutionUs = 0,
): { rate: number; error: number } {
  checkRun(windowUs, liveS, resolutionUs);
  const tau = windowUs * 1e-6;
  const r = counts.map((c) => c / liveS);
  let rate = 0;
  if (resolutionUs > 0) {
    const m = ticks(windowUs, resolutionUs);
    const delta = resolutionUs * 1e-6;
    const all = (k: number): number => r.reduce((p, rj) => p * -Math.expm1(-rj * k * delta), 1);
    rate = (all(m + 1) - all(m)) / delta;
  } else {
    r.forEach((ri, i) => {
      let p = ri;
      r.forEach((rj, j) => {
        if (j !== i) p *= -Math.expm1(-rj * tau);
      });
      rate += p;
    });
  }
  const rel = Math.sqrt(counts.reduce((s, c) => s + (c > 0 ? 1 / c : 0), 0));
  return { rate, error: rate * rel };
}

/** Hit counts per (station, axis) stream, ordered station 0 X, station 0 Y, station 1 X, … */
export function streamCounts(g: TelescopeGeometry, hits: readonly Hit[]): number[] {
  const out = new Array<number>(g.stationZCm.length * 2).fill(0);
  for (const h of hits) {
    const c = g.channelMap[h.channel];
    if (c !== undefined) out[c.station * 2 + (c.axis === "x" ? 0 : 1)]!++;
  }
  return out;
}

/** Default offsets (µs): far beyond any physical window and well below a minute. */
export const DEFAULT_OFFSETS_US = [1_000, 2_000, 3_000, 5_000, 8_000, 13_000];

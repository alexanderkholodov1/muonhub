/**
 * Deterministic Forbush-decrease detector (spec 0100 FR4; THEORETICAL-FOUNDATION §0.4, §10). On a
 * count-rate series (a neutron monitor, or a detector's rate corrected for live time):
 *
 * 1. baseline(t) = median of the values in [t − baselineHours, t), when at least half the window
 *    has values;
 * 2. a decrease starts at the first point (the "crossing") from which every point of
 *    `persistenceHours` (and at least 3 points) is `thresholdPct` % or more below its baseline and,
 *    where the points have a σ, at least 3σ below it; that baseline is kept for the whole event;
 * 3. the minimum is the lowest value within `searchHours` after the crossing; depth = 1 − min/baseline;
 * 4. half recovery is the first point after the minimum back above baseline · (1 − depth/2);
 * 5. the search resumes after the half recovery (or after the search window when there is none).
 *
 * One hour of a 25 cm² detector scatters 1 %: a single point under the threshold is counting noise.
 * A value that is not a positive number is an instrument that was not measuring, and is left out.
 *
 * Same input, same answer: no fitting, no randomness. The detector finds dips; whether a dip is a
 * Forbush decrease is a judgement that also needs the solar-wind context (storm events, Dst).
 */
import { median } from "@muonhub/physics";
import { HOUR_MS, type ExternalPoint } from "./types.js";

export interface ForbushOptions {
  /** Default 24 h. */
  readonly baselineHours?: number;
  /** Default 3 % (neutron monitors); muon detectors see smaller decreases. */
  readonly thresholdPct?: number;
  /** Default 72 h. */
  readonly searchHours?: number;
  /** How long the values must stay down. Default 3 h; never fewer than 3 points. */
  readonly persistenceHours?: number;
}

export interface ForbushDecrease {
  readonly crossing: number;
  readonly baseline: number;
  readonly minimumAt: number;
  readonly minimum: number;
  /** Depth of the minimum below the baseline (%). */
  readonly depthPct: number;
  /** First time back above half the depth; absent when the series ends first. */
  readonly halfRecovery?: number;
}

const MIN_POINTS = 3;
const MIN_SIGMA = 3;

export function detectForbushDecreases(
  points: readonly ExternalPoint[],
  options: ForbushOptions = {},
): ForbushDecrease[] {
  const baselineMs = (options.baselineHours ?? 24) * HOUR_MS;
  const threshold = (options.thresholdPct ?? 3) / 100;
  const searchMs = (options.searchHours ?? 72) * HOUR_MS;
  const persistMs = (options.persistenceHours ?? 3) * HOUR_MS;
  if (!(baselineMs > 0 && threshold > 0 && searchMs > 0 && persistMs > 0)) {
    throw new RangeError("the hours and thresholdPct must be positive");
  }
  const p = points
    .filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v) && x.v > 0)
    .sort((a, b) => a.t - b.t);
  if (p.length < MIN_POINTS) return [];
  const step = typicalStep(p);
  const needed = Math.max(1, Math.floor(baselineMs / step / 2));
  const persist = Math.max(MIN_POINTS, Math.ceil(persistMs / step));
  const down = (x: ExternalPoint, baseline: number): boolean =>
    x.v <= baseline * (1 - threshold) &&
    (x.sigma === undefined || baseline - x.v >= MIN_SIGMA * x.sigma);

  const out: ForbushDecrease[] = [];
  let from = 0; // first index allowed to start a new event
  let lo = 0; // start of the baseline window
  const window: number[] = []; // its values, ascending
  for (let i = 0; i < p.length; i++) {
    const { t, v } = p[i]!;
    while (p[lo]!.t < t - baselineMs) window.splice(lowerBound(window, p[lo++]!.v), 1);
    const mid = window.length >> 1;
    const baseline =
      window.length === 0
        ? 0
        : window.length % 2 === 1
          ? window[mid]!
          : (window[mid - 1]! + window[mid]!) / 2;
    const enough = window.length >= needed;
    window.splice(lowerBound(window, v), 0, v);
    if (i < from || !enough) continue;
    const run = p.slice(i, i + persist);
    // A gap in the run leaves it unproven.
    const whole = run.length === persist && run[persist - 1]!.t - t <= (persist - 0.5) * step;
    if (!whole || !run.every((x) => down(x, baseline))) continue;

    let k = i;
    for (let j = i; j < p.length && p[j]!.t <= t + searchMs; j++) if (p[j]!.v < p[k]!.v) k = j;
    const minimum = p[k]!.v;
    const depth = 1 - minimum / baseline;
    const level = baseline * (1 - depth / 2);
    let r = -1;
    for (let j = k + 1; j < p.length; j++) {
      if (p[j]!.v >= level) {
        r = j;
        break;
      }
    }
    out.push({
      crossing: t,
      baseline,
      minimumAt: p[k]!.t,
      minimum,
      depthPct: depth * 100,
      ...(r < 0 ? {} : { halfRecovery: p[r]!.t }),
    });
    if (r < 0) {
      const end = p.findIndex((x) => x.t > t + searchMs);
      if (end < 0) break;
      from = end;
    } else {
      from = r + 1;
    }
  }
  return out;
}

/** First index of an ascending list whose value is ≥ v. */
function lowerBound(sorted: readonly number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function typicalStep(p: readonly ExternalPoint[]): number {
  const d = p
    .slice(1)
    .map((x, i) => x.t - p[i]!.t)
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  return d.length === 0 ? HOUR_MS : d[Math.floor(d.length / 2)]!;
}

/**
 * Values as % deviation from the median of the whole series (for overlays on one axis). A series
 * whose median is 0 has no such scale: nothing is returned.
 */
export function relativeToMedian(points: readonly ExternalPoint[]): ExternalPoint[] {
  if (points.length === 0) return [];
  const m = median(points.map((x) => x.v));
  if (!(m !== 0 && Number.isFinite(m))) return [];
  return points.map((x) => ({ t: x.t, v: (x.v / m - 1) * 100 }));
}

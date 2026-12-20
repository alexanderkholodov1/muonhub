/**
 * Deterministic Forbush-decrease detector (spec 0100 FR4). On a count-rate series (a neutron
 * monitor, or a muon rate already corrected for live time and pressure):
 *
 * 1. baseline(t) = median of the values in [t − baselineHours, t), when at least half the window
 *    has values;
 * 2. a decrease starts at the first point whose value is `thresholdPct` % or more below its
 *    baseline (the "crossing"); that baseline is kept for the whole event;
 * 3. the minimum is the lowest value within `searchHours` after the crossing; depth = 1 − min/baseline;
 * 4. half recovery is the first point after the minimum back above baseline · (1 − depth/2);
 * 5. the search resumes after the half recovery (or after the search window when there is none).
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

export function detectForbushDecreases(
  points: readonly ExternalPoint[],
  options: ForbushOptions = {},
): ForbushDecrease[] {
  const baselineMs = (options.baselineHours ?? 24) * HOUR_MS;
  const threshold = (options.thresholdPct ?? 3) / 100;
  const searchMs = (options.searchHours ?? 72) * HOUR_MS;
  if (!(baselineMs > 0 && threshold > 0 && searchMs > 0)) {
    throw new RangeError("baselineHours, thresholdPct and searchHours must be positive");
  }
  const p = [...points].sort((a, b) => a.t - b.t);
  if (p.length < 3) return [];
  const step = typicalStep(p);
  const needed = Math.max(1, Math.floor(baselineMs / step / 2));

  const out: ForbushDecrease[] = [];
  let from = 0; // first index allowed to start a new event
  let lo = 0; // start of the baseline window
  for (let i = 0; i < p.length; i++) {
    const t = p[i]!.t;
    while (p[lo]!.t < t - baselineMs) lo += 1;
    if (i < from || i - lo < needed) continue;
    const baseline = median(p.slice(lo, i).map((x) => x.v));
    if (!(baseline > 0) || p[i]!.v > baseline * (1 - threshold)) continue;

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

function typicalStep(p: readonly ExternalPoint[]): number {
  const d = p
    .slice(1)
    .map((x, i) => x.t - p[i]!.t)
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  return d.length === 0 ? HOUR_MS : d[Math.floor(d.length / 2)]!;
}

/** Values as % deviation from the median of the whole series (for overlays on one axis). */
export function relativeToMedian(points: readonly ExternalPoint[]): ExternalPoint[] {
  if (points.length === 0) return [];
  const m = median(points.map((x) => x.v));
  if (!(m !== 0 && Number.isFinite(m))) return points.map((x) => ({ t: x.t, v: 0 }));
  return points.map((x) => ({ t: x.t, v: (x.v / m - 1) * 100 }));
}

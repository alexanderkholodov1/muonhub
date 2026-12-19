/**
 * Pure helpers of the calibration manager (spec 0095 FR18): hourly summaries to the inputs of the
 * calibration routines, and the parameter set of a new calibration version.
 */
import type { v2 } from "@muonhub/shared";
import {
  PHYSICS_VERSION,
  type AmplitudeHistogram,
  type HourlyPoint,
  type StoredParameter,
} from "@muonhub/physics";

/**
 * Sum of the fixed-bin hourly histograms over the range (saturated events kept apart). The
 * spectrum is built only from these event-level histograms, never from minute means.
 */
export function mergeHourHistograms(
  hours: readonly Pick<v2.HourEntry, "histogram" | "saturated">[],
  edges: readonly number[],
  unit: "mV" | "adc",
): AmplitudeHistogram {
  const n = edges.length - 1;
  const counts = new Array<number>(Math.max(n, 0)).fill(0);
  let saturated = 0;
  let used = 0;
  for (const h of hours) {
    if (h.histogram === undefined || h.histogram.length !== n) continue;
    used++;
    h.histogram.forEach((c, i) => (counts[i] = (counts[i] as number) + c));
    saturated += h.saturated ?? 0;
  }
  const total = counts.reduce((a, c) => a + c, 0) + saturated;
  return {
    status: used > 0 && n >= 1 ? "ok" : "not-computable",
    edges,
    unit,
    counts: used > 0 ? counts : [],
    underflow: 0,
    overflow: 0,
    saturated,
    nonFinite: 0,
    total,
    provenance: {
      fn: "mergeHourHistograms",
      version: PHYSICS_VERSION,
      params: { hours: used, bins: n },
    },
  };
}

/** Hour entries as barometric fit points; the live time is nominal when not measured. */
export function hourlyPoints(hours: readonly v2.HourEntry[]): HourlyPoint[] {
  return hours.map((h) => ({
    hourStart: h.hourStart,
    counts: h.n,
    liveMs: h.liveMs ?? h.completeMinutes * 60_000,
    ...(h.pressureHpa === undefined ? {} : { pressureHpa: h.pressureHpa }),
    ...(h.temperatureC === undefined ? {} : { temperatureC: h.temperatureC }),
  }));
}

export function nextCalibrationVersion(cals: readonly v2.Calibration[]): number {
  return cals.reduce((m, c) => Math.max(m, c.version), 0) + 1;
}

/** Stored parameters as the routines' parameter shape. */
export function toStored(
  params: Readonly<Record<string, v2.CalibrationParameter>>,
): Record<string, StoredParameter> {
  const out: Record<string, StoredParameter> = {};
  for (const [k, p] of Object.entries(params)) out[k] = { ...p };
  return out;
}

/** The latest calibration (highest version), or undefined. */
export function latestCalibration(cals: readonly v2.Calibration[]): v2.Calibration | undefined {
  return [...cals].sort((a, b) => b.version - a.version)[0];
}

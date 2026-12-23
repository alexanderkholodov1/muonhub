/** The amplitude spectrum of some hours with its fit, and the quality figures of some minutes. */
import type { v2 } from "@muonhub/shared";
import {
  binSeries,
  binZScores,
  fitMpv,
  moyalPdf,
  qualityStats,
  rollingStats,
  type AmplitudeHistogram,
  type RecipeInput,
} from "@muonhub/physics";
import { mergeHourHistograms } from "./calibration-helpers.js";
import { HOUR_MS } from "./data.js";

export interface Spectrum {
  readonly unit: "mV" | "adc";
  /** Undefined when the device declares no bins or no hour has a histogram. */
  readonly histogram: AmplitudeHistogram | undefined;
  readonly fit: ReturnType<typeof fitMpv> | undefined;
  readonly centers: readonly { x: number; y: number }[];
  /** The fitted shape at the bins' centres, scaled to the highest bin; empty without a fit. */
  readonly fitCurve: readonly { x: number; y: number }[];
}

export function spectrumOf(
  hours: readonly v2.HourEntry[],
  binning: { edges: readonly number[]; unit: "mV" | "adc" } | undefined,
): Spectrum {
  const unit = binning?.unit ?? "mV";
  const h = binning === undefined ? undefined : mergeHourHistograms(hours, binning.edges, unit);
  if (h === undefined || h.status !== "ok")
    return { unit, histogram: undefined, fit: undefined, centers: [], fitCurve: [] };
  const fit = fitMpv(h);
  const centers = h.counts.map((c, i) => ({
    x: ((h.edges[i] as number) + (h.edges[i + 1] as number)) / 2,
    y: c,
  }));
  const { status, mpv, width } = fit;
  if (status !== "ok" || mpv === undefined || width === undefined)
    return { unit, histogram: h, fit, centers, fitCurve: [] };
  const peak = centers.reduce((m, p) => Math.max(m, p.y), 0);
  const fitCurve = centers.map((p) => ({
    x: p.x,
    y: (peak * moyalPdf(p.x, mpv, width)) / moyalPdf(mpv, mpv, width),
  }));
  return { unit, histogram: h, fit, centers, fitCurve };
}

/** Coverage and gaps of a range, and how its hours depart from each other. */
export function qualityOf(input: Pick<RecipeInput, "minutes" | "fromTs" | "toTs">) {
  const { minutes, fromTs, toTs } = input;
  const bins = binSeries(minutes, { fromTs, toTs, binMs: HOUR_MS }).filter(
    (b): b is NonNullable<typeof b> => b !== undefined,
  );
  return {
    stats: qualityStats(minutes, fromTs, toTs),
    bins,
    z: binZScores(bins),
    rolling: rollingStats(bins, HOUR_MS, 6),
  };
}

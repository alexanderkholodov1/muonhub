/**
 * Noise threshold as a suggestion only (spec 0085 FR7; ADR-006).
 *
 * The routine looks for a low-amplitude noise lobe separated from the main (MIP-type) peak by a
 * valley and proposes the valley as a threshold, with its diagnostics. It never removes events:
 * applying a threshold is a recipe step on stored data, chosen by the user.
 */
import {
  buildAmplitudeHistogram,
  findPeaks,
  mainPeak,
  type AmplitudeHistogram,
  type Binning,
} from "./spectrum.js";
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";

export interface ThresholdSuggestion {
  readonly status: ResultStatus;
  /** Proposed threshold in the binning unit (valley between noise lobe and main peak). */
  readonly suggestedThreshold?: number;
  readonly reason: string;
  /** Number of input values — always equal to what the caller passed; nothing is removed. */
  readonly inputCount: number;
  readonly diagnostics: {
    readonly mainPeakBin?: number;
    readonly noisePeakBin?: number;
    readonly valleyBin?: number;
  };
  readonly provenance: Provenance;
}

export interface NoiseOptions {
  /** A valley must be below this fraction of the smaller of the two peaks. Default 0.5. */
  readonly valleyDepth?: number;
}

export function suggestNoiseThreshold(
  amplitudes: Iterable<number>,
  binning: Binning,
  opts: NoiseOptions = {},
): ThresholdSuggestion {
  const h = buildAmplitudeHistogram(amplitudes, binning, {
    value: Number.MAX_VALUE,
    unit: binning.unit,
  });
  return suggestNoiseThresholdFromHistogram(h, opts);
}

/**
 * The same valley search on an existing histogram (e.g. the merged hourly histograms of day
 * summaries, spec 0095 FR6).
 */
export function suggestNoiseThresholdFromHistogram(
  h: AmplitudeHistogram,
  opts: NoiseOptions = {},
): ThresholdSuggestion {
  const valleyDepth = opts.valleyDepth ?? 0.5;
  const prov = provenance("suggestNoiseThreshold", { valleyDepth, bins: h.edges.length - 1 });
  const base = { inputCount: h.total, provenance: prov };
  if (h.status !== "ok" || h.counts.length < 3) {
    return {
      ...base,
      status: "not-computable",
      reason: "histogram not available",
      diagnostics: {},
    };
  }
  const peaks = findPeaks(h, valleyDepth);
  const noise = peaks[0];
  const main = mainPeak(peaks);
  // The valley right after the lobe: beyond it the spectrum is particles, even before their peak.
  const next = peaks[1];
  if (noise === undefined || main === undefined || next === undefined) {
    return {
      ...base,
      status: "not-computable",
      reason: "no lobe separated from the main peak by a valley; nothing to suggest",
      diagnostics: main === undefined ? {} : { mainPeakBin: main.bin },
    };
  }
  return {
    ...base,
    status: "ok",
    suggestedThreshold: h.edges[next.valleyBefore] as number,
    reason: "valley between a low-amplitude lobe and the main peak (suggestion only)",
    diagnostics: {
      mainPeakBin: main.bin,
      noisePeakBin: noise.bin,
      valleyBin: next.valleyBefore,
    },
  };
}

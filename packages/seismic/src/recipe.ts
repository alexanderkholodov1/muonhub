/**
 * The versioned feature recipe (spec 0097 FR2, FR3). Cloud features are recomputed from the local
 * samples with exactly this recipe and compared within `tolerances`; any change that can alter a
 * feature for the same samples is a new `version`.
 */

export interface FeatureRecipe {
  readonly id: "seismic-minute-features";
  readonly version: number;
  /** Sensor output units; the instrument response is unknown, so nothing is converted to m/s. */
  readonly unit: "count";
  readonly passband: {
    readonly lowHz: number;
    readonly highHz: number;
    readonly design: string;
  };
  readonly staS: number;
  readonly ltaS: number;
  /** Extra settling time after the LTA window before band-limited values are trusted. */
  readonly settleS: number;
  readonly triggerOn: number;
  readonly triggerOff: number;
  readonly maxEventS: number;
  /** Consecutive samples farther apart than gapFactor sample periods are separated by a gap. */
  readonly gapFactor: number;
  /** A complete minute has round(60·rate) ± completeTolerance samples. */
  readonly completeTolerance: number;
  readonly tolerances: { readonly relative: number; readonly absolute: number };
  readonly definitions: Readonly<Record<string, string>>;
}

export const SEISMIC_FEATURE_RECIPE: FeatureRecipe = {
  id: "seismic-minute-features",
  version: 1,
  unit: "count",
  passband: {
    lowHz: 1,
    highHz: 10,
    design:
      "2nd-order Butterworth high-pass at lowHz cascaded with a 2nd-order Butterworth low-pass at highHz (RBJ biquads, bilinear transform with prewarping at the declared rate, Q = 1/√2), transposed direct form II, state reset at each segment start, input offset by the segment's first sample",
  },
  staS: 1,
  ltaS: 30,
  settleS: 10,
  triggerOn: 4,
  triggerOff: 1.5,
  maxEventS: 120,
  gapFactor: 1.5,
  completeTolerance: 1,
  tolerances: { relative: 1e-9, absolute: 1e-9 },
  definitions: {
    samples: "number of samples of the channel in the minute",
    mean: "arithmetic mean of the samples (counts)",
    rms: "√(mean((x − mean)²)) — demeaned RMS (counts)",
    peak: "max |x − mean| (counts)",
    min: "minimum sample (counts)",
    max: "maximum sample (counts)",
    bandRms:
      "√(mean(y²)) of the band-passed signal y over the minute; absent when the minute overlaps warm-up",
    triggers:
      "number of STA/LTA events whose onset falls in the minute (characteristic function y², trailing moving windows STA = staS and LTA = ltaS ending at the current sample, on at ratio ≥ triggerOn, off when < triggerOff, closed and marked truncated after maxEventS or at a segment end); absent when the minute overlaps warm-up",
    warmup:
      "true when any sample of the minute is within ltaS + settleS of its segment start; band-limited values are then absent, never 0",
    segment:
      "maximal run of samples whose consecutive times differ by ≤ gapFactor sample periods and increase strictly",
    completeMinute:
      "UTC minute [m, m + 60 s) whose samples all lie in one segment and number round(60·rate) ± completeTolerance",
  },
};

/** True when two recomputed features agree within the recipe tolerance. */
export function withinTolerance(
  a: number,
  b: number,
  recipe: FeatureRecipe = SEISMIC_FEATURE_RECIPE,
): boolean {
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  const diff = Math.abs(a - b);
  return (
    diff <= recipe.tolerances.absolute ||
    diff <= recipe.tolerances.relative * Math.max(Math.abs(a), Math.abs(b))
  );
}

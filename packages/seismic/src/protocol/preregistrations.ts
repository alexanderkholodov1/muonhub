/**
 * Committed protocol templates. A test pins each template's hash: editing a template after results
 * were seen changes the hash and fails the test, so a change must be a new, named template.
 */
import { SEISMIC_FEATURE_RECIPE } from "../recipe.js";
import type { ProtocolTemplate } from "./preregistration.js";

/**
 * Exploratory template 1 (2026-12-19): hourly bins, lags −24…+24 h, band-limited RMS of the
 * vertical channel and the event count over all channels, pressure and temperature as nuisance,
 * phase-randomized null with 999 surrogates.
 */
export const EXPLORATORY_TEMPLATE_V1: ProtocolTemplate = {
  schema: "muonhub-seismic-preregistration",
  version: 1,
  title:
    "Exploratory association between the seismic channel and the charged-particle rate at one station",
  hypothesis:
    "Null hypothesis: the hourly seismic observables and the live-time-corrected charged-particle rate are not associated beyond what their own autocorrelation, barometric pressure and temperature explain. This is an exploratory test: a rejection is first a reason to look for instrumental causes (vibration, tilt, shared power or temperature); it is not a replication of any published result and says nothing about future earthquakes.",
  observables: {
    particle: "live-time-corrected-rate",
    seismic: [
      { feature: "bandRms", channel: 0 },
      { feature: "triggers", channel: "sum" },
    ],
  },
  aggregation: { binMinutes: 60, minCoverage: 0.75 },
  lags: { minBins: -24, maxBins: 24, step: 1 },
  windows: [{ fromFraction: 0, toFraction: 1 }],
  nuisance: { covariates: ["pressure", "temperature"], residualize: "both" },
  missingData: "mask",
  statistic: "pearson",
  null: { method: "phase", surrogates: 999, seed: 20261219, blockLength: "rule" },
  minPairs: 24,
  alpha: 0.05,
  recipe: { id: SEISMIC_FEATURE_RECIPE.id, version: SEISMIC_FEATURE_RECIPE.version },
};

/**
 * Exploratory template 2 (2026-12-22): template 1 made to stand drifts and outliers. Template 1
 * takes two independent series that drift by 3σ for a signal in most cases, and one extreme bin with
 * sparse events in half of them. Here ranks replace values and a straight line in time is a covariate.
 * The null stays phase-randomized: resampling blocks breaks a daily cycle, and two independent series
 * that both have one then pass for associated in 8 of 10 cases.
 */
export const EXPLORATORY_TEMPLATE_V2: ProtocolTemplate = {
  ...EXPLORATORY_TEMPLATE_V1,
  nuisance: { covariates: ["pressure", "temperature", "time"], residualize: "both" },
  statistic: "spearman",
  null: { method: "phase", surrogates: 999, seed: 20261222, blockLength: "rule" },
};

export const PROTOCOL_TEMPLATES: Readonly<Record<string, ProtocolTemplate>> = {
  "exploratory-v1": EXPLORATORY_TEMPLATE_V1,
  "exploratory-v2": EXPLORATORY_TEMPLATE_V2,
};

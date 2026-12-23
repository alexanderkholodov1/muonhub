/**
 * Calibration routines that only PROPOSE (spec 0095 FR6; reset record §3.4, A.7.9; ADR-006).
 *
 * Each routine reuses the validated physics function (noise valley, Moyal MPV fit, barometric β
 * regression) and turns its result into proposals for named calibration parameters with origin
 * `automatic`. The user accepts or edits a proposal; `mergeProposals` never changes a locked
 * parameter and never touches stored data.
 */
import { fitBarometricBeta, type BetaFitOptions, type HourlyPoint } from "./barometric.js";
import { suggestNoiseThresholdFromHistogram, type NoiseOptions } from "./noise.js";
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";
import { fitMpv, type AmplitudeHistogram } from "./spectrum.js";

/** Canonical calibration parameter names used by routines and recipes. */
export const CALIBRATION_PARAMETERS = {
  noiseThreshold: "noiseThreshold",
  mpv: "mpv",
  betaPercentPerHpa: "betaPercentPerHpa",
  p0Hpa: "p0Hpa",
  deadTimeUs: "deadTimeUs",
} as const;

export interface ParameterProposal {
  readonly name: string;
  readonly value: number;
  readonly unit: string;
  readonly uncertainty?: number | undefined;
  readonly origin: "automatic";
  /** `fn@version` of the routine that produced it. */
  readonly routine: string;
}

export interface CalibrationProposal {
  readonly status: ResultStatus;
  readonly routine: "noise" | "mpv" | "beta";
  readonly proposals: readonly ParameterProposal[];
  readonly reason: string;
  /** Routine-specific diagnostics (residuals, peak bins…). */
  readonly diagnostics: Readonly<Record<string, unknown>>;
  readonly provenance: Provenance;
}

const routineId = (p: Provenance): string => `${p.fn}@${p.version}`;

/** Noise threshold from an amplitude histogram (the valley below the main peak). */
export function proposeNoiseThreshold(
  h: AmplitudeHistogram,
  opts: NoiseOptions = {},
): CalibrationProposal {
  const s = suggestNoiseThresholdFromHistogram(h, opts);
  const proposals: ParameterProposal[] =
    s.status === "ok" && s.suggestedThreshold !== undefined
      ? [
          {
            name: CALIBRATION_PARAMETERS.noiseThreshold,
            value: s.suggestedThreshold,
            unit: h.unit,
            // Half a bin: the valley is located to the bin resolution.
            uncertainty: binWidthAt(h, s.diagnostics.valleyBin) / 2,
            origin: "automatic",
            routine: routineId(s.provenance),
          },
        ]
      : [];
  return {
    status: s.status,
    routine: "noise",
    proposals,
    reason: s.reason,
    diagnostics: { ...s.diagnostics },
    provenance: s.provenance,
  };
}

function binWidthAt(h: AmplitudeHistogram, bin: number | undefined): number {
  if (bin === undefined || bin + 1 >= h.edges.length) return 0;
  return (h.edges[bin + 1] as number) - (h.edges[bin] as number);
}

/** MPV of the deposited-amplitude spectrum (Moyal fit). */
export function proposeMpv(h: AmplitudeHistogram, regionFraction = 0.25): CalibrationProposal {
  const f = fitMpv(h, regionFraction);
  const ok = f.status === "ok" && f.mpv !== undefined;
  return {
    status: f.status,
    routine: "mpv",
    proposals: ok
      ? [
          {
            name: CALIBRATION_PARAMETERS.mpv,
            value: f.mpv as number,
            unit: f.unit,
            ...(f.sigmaMpv === undefined ? {} : { uncertainty: f.sigmaMpv }),
            origin: "automatic",
            routine: routineId(f.provenance),
          },
        ]
      : [],
    reason: ok
      ? "Moyal fit around the main peak"
      : `MPV fit not possible: ${f.reason ?? "too few events"}`,
    diagnostics: { width: f.width, binsUsed: f.binsUsed },
    provenance: f.provenance,
  };
}

export interface BetaResidual {
  readonly hourStart: number;
  /** ln-rate residual after the pressure (and temperature) terms, in %. */
  readonly residualPercent: number;
}

/**
 * Barometric β and P₀ from hourly points, with per-hour residuals (in %) for inspection. Proposed
 * even when the fit is not significant enough to apply (the user decides), with the reason.
 */
export function proposeBeta(
  hours: readonly HourlyPoint[],
  opts: BetaFitOptions = {},
): CalibrationProposal {
  const fit = fitBarometricBeta(hours, opts);
  if (fit.status !== "ok" || fit.beta === undefined || fit.p0Hpa === undefined) {
    return {
      status: fit.status,
      routine: "beta",
      proposals: [],
      reason: fit.reason,
      diagnostics: { hoursUsed: fit.hoursUsed, hoursExcluded: fit.hoursExcluded },
      provenance: fit.provenance,
    };
  }
  const beta = fit.beta;
  const p0 = fit.p0Hpa;
  const tc = fit.temperatureCoef;
  const used = hours.filter(
    (h) =>
      h.counts > 0 && h.liveMs > 0 && h.pressureHpa !== undefined && Number.isFinite(h.pressureHpa),
  );
  const t0 =
    tc === undefined ? 0 : used.reduce((s, h) => s + (h.temperatureC ?? 0), 0) / used.length;
  const corrected = used.map((h) => {
    const y = Math.log(h.counts / (h.liveMs / 1000));
    const term =
      (beta / 100) * ((h.pressureHpa as number) - p0) +
      (tc === undefined ? 0 : (tc / 100) * ((h.temperatureC ?? t0) - t0));
    return { hourStart: h.hourStart, v: y - term, w: h.counts };
  });
  let sw = 0;
  let swv = 0;
  for (const c of corrected) {
    sw += c.w;
    swv += c.w * c.v;
  }
  const level = swv / sw;
  const residuals: BetaResidual[] = corrected.map((c) => ({
    hourStart: c.hourStart,
    residualPercent: 100 * (c.v - level),
  }));
  const routine = routineId(fit.provenance);
  return {
    status: "ok",
    routine: "beta",
    proposals: [
      {
        name: CALIBRATION_PARAMETERS.betaPercentPerHpa,
        value: beta,
        unit: "%/hPa",
        ...(fit.sigmaBeta === undefined ? {} : { uncertainty: fit.sigmaBeta }),
        origin: "automatic",
        routine,
      },
      { name: CALIBRATION_PARAMETERS.p0Hpa, value: p0, unit: "hPa", origin: "automatic", routine },
    ],
    reason: fit.applied
      ? "significant fit in the plausible range"
      : `${(fit.significance ?? 0) >= (opts.gateSigma ?? 3) ? "significant but not plausible" : "not significant"}: ${fit.reason}`,
    diagnostics: {
      significance: fit.significance,
      applied: fit.applied,
      hoursUsed: fit.hoursUsed,
      hoursExcluded: fit.hoursExcluded,
      temperatureCoef: tc,
      residuals,
    },
    provenance: fit.provenance,
  };
}

/** A calibration parameter as stored (shape of `v2.CalibrationParameter`). */
export interface StoredParameter {
  readonly value: number;
  readonly unit: string;
  readonly origin: "default" | "automatic" | "manual" | "imported";
  readonly uncertainty?: number | undefined;
  readonly locked: boolean;
  readonly routine?: string | undefined;
}

export interface MergeResult {
  readonly parameters: Readonly<Record<string, StoredParameter>>;
  readonly applied: readonly string[];
  /** Proposals refused because the parameter is locked. */
  readonly refusedLocked: readonly string[];
  readonly provenance: Provenance;
}

/**
 * Accepted proposals into a parameter set for a NEW calibration version. A locked parameter is
 * never changed; everything else is copied unchanged.
 */
export function mergeProposals(
  current: Readonly<Record<string, StoredParameter>>,
  accepted: readonly ParameterProposal[],
): MergeResult {
  const parameters: Record<string, StoredParameter> = { ...current };
  const applied: string[] = [];
  const refusedLocked: string[] = [];
  for (const p of accepted) {
    if (current[p.name]?.locked === true) {
      refusedLocked.push(p.name);
      continue;
    }
    parameters[p.name] = {
      value: p.value,
      unit: p.unit,
      origin: "automatic",
      locked: false,
      routine: p.routine,
      ...(p.uncertainty === undefined ? {} : { uncertainty: p.uncertainty }),
    };
    applied.push(p.name);
  }
  return {
    parameters,
    applied,
    refusedLocked,
    provenance: provenance("mergeProposals", { accepted: accepted.map((p) => p.name) }),
  };
}

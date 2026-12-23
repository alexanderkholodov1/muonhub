/**
 * The pre-registration of an exploratory correlation (spec 0097 FR7; backlog B-SE-05, physicist's
 * protocol of 2026-11-06). Everything that could be tuned after seeing a result — observables,
 * span, aggregation, lag range, nuisance model, missing-data policy, statistic, null model, the
 * full trial family and α — is fixed here and frozen by the SHA-256 of its canonical JSON before
 * any result is computed. The run refuses an object whose hash does not match.
 */
import { canonicalJson } from "./canonical.js";
import { sha256Hex } from "./sha256.js";

export type SeismicFeature = "rms" | "peak" | "bandRms" | "triggers";

export interface SeismicObservable {
  readonly feature: SeismicFeature;
  /** A channel index, or "sum" (sum over channels; meaningful for triggers). */
  readonly channel: number | "sum";
}

/** `time`: a straight line over the span, for slow drifts of gain or sensor. */
export type Covariate = "pressure" | "temperature" | "nmdb" | "time";

export interface ProtocolTemplate {
  readonly schema: "muonhub-seismic-preregistration";
  readonly version: 1;
  readonly title: string;
  readonly hypothesis: string;
  readonly observables: {
    /** Counts over live time where the record has it; otherwise nominal (listed as a limitation). */
    readonly particle: "live-time-corrected-rate";
    readonly seismic: readonly SeismicObservable[];
  };
  /** Bins of `binMinutes`; a bin is used when at least `minCoverage` of its minutes are complete. */
  readonly aggregation: { readonly binMinutes: number; readonly minCoverage: number };
  /** Lag k: particle[t] against seismic[t − k] (positive k: seismic leads), in bins. */
  readonly lags: { readonly minBins: number; readonly maxBins: number; readonly step: number };
  /** Sub-windows of the span as fractions [from, to); the whole span is [0, 1). */
  readonly windows: readonly { readonly fromFraction: number; readonly toFraction: number }[];
  readonly nuisance: {
    readonly covariates: readonly Covariate[];
    /** Residualize the particle rate only, or both series, on the covariates. */
    readonly residualize: "particle" | "both";
  };
  /**
   * "mask": bins below coverage are missing; each trial uses the pairs where both sides exist;
   * surrogates are drawn on the series with missing bins filled by its mean, then re-masked.
   */
  readonly missingData: "mask";
  readonly statistic: "pearson" | "spearman";
  readonly null: {
    readonly method: "phase" | "block-bootstrap";
    readonly surrogates: number;
    readonly seed: number;
    /** "rule": max over observables of the block-length rule of @muonhub/physics. */
    readonly blockLength: "rule" | number;
  };
  /** A trial with fewer pairs is not computable (and never counted as a result). */
  readonly minPairs: number;
  readonly alpha: number;
  readonly recipe: { readonly id: string; readonly version: number };
}

export interface PreRegistration extends ProtocolTemplate {
  readonly registeredAt: string;
  readonly span: { readonly fromTs: number; readonly toTs: number };
  readonly particleStreamId: string;
  readonly seismicStreamId: string;
}

export interface FrozenPreRegistration {
  readonly protocol: PreRegistration;
  readonly canonical: string;
  readonly hash: string;
}

/** Number of lags of the family. */
export function lagValues(p: ProtocolTemplate): number[] {
  const out: number[] = [];
  for (let k = p.lags.minBins; k <= p.lags.maxBins; k += p.lags.step) out.push(k);
  return out;
}

/** Size of the trial family: observables × lags × windows. */
export function familySize(p: ProtocolTemplate): number {
  return p.observables.seismic.length * lagValues(p).length * p.windows.length;
}

export function observableLabel(o: SeismicObservable): string {
  return `${o.feature}:${o.channel}`;
}

/** Problems that make a pre-registration unusable (empty when valid). */
export function validatePreRegistration(p: PreRegistration): string[] {
  const problems: string[] = [];
  const int = (v: number) => Number.isInteger(v);
  if (p.schema !== "muonhub-seismic-preregistration" || p.version !== 1)
    problems.push("unknown schema or version");
  if (!(p.span.toTs > p.span.fromTs)) problems.push("span must end after it starts");
  if (p.span.fromTs % 60_000 !== 0 || p.span.toTs % 60_000 !== 0)
    problems.push("span edges must be minute starts");
  if (Number.isNaN(Date.parse(p.registeredAt))) problems.push("registeredAt must be an ISO date");
  if (p.observables.seismic.length === 0) problems.push("at least one seismic observable");
  if (!int(p.aggregation.binMinutes) || p.aggregation.binMinutes < 1)
    problems.push("binMinutes must be an integer ≥ 1");
  if (!(p.aggregation.minCoverage > 0 && p.aggregation.minCoverage <= 1))
    problems.push("minCoverage in (0, 1]");
  if (
    !int(p.lags.minBins) ||
    !int(p.lags.maxBins) ||
    !int(p.lags.step) ||
    p.lags.step < 1 ||
    p.lags.minBins > p.lags.maxBins
  ) {
    problems.push("lags must be integers with minBins ≤ maxBins and step ≥ 1");
  }
  if (p.windows.length === 0) problems.push("at least one window");
  for (const w of p.windows) {
    if (!(w.fromFraction >= 0 && w.toFraction <= 1 && w.fromFraction < w.toFraction))
      problems.push("windows within [0, 1)");
  }
  if (!int(p.null.surrogates) || p.null.surrogates < 19) problems.push("at least 19 surrogates");
  if (!int(p.null.seed)) problems.push("integer seed");
  if (p.null.blockLength !== "rule" && (!int(p.null.blockLength) || p.null.blockLength < 1))
    problems.push("block length ≥ 1 or 'rule'");
  if (!int(p.minPairs) || p.minPairs < 3) problems.push("minPairs ≥ 3");
  if (!(p.alpha > 0 && p.alpha < 1)) problems.push("alpha in (0, 1)");
  if (p.particleStreamId.length === 0 || p.seismicStreamId.length === 0)
    problems.push("both stream ids");
  return problems;
}

/** Makes a pre-registration from a committed template, a span and the streams. */
export function instantiateProtocol(
  template: ProtocolTemplate,
  o: {
    fromTs: number;
    toTs: number;
    registeredAt: string;
    particleStreamId: string;
    seismicStreamId: string;
  },
): PreRegistration {
  return {
    ...template,
    registeredAt: o.registeredAt,
    span: { fromTs: o.fromTs, toTs: o.toTs },
    particleStreamId: o.particleStreamId,
    seismicStreamId: o.seismicStreamId,
  };
}

/** Freezes a pre-registration: validates it and fixes its canonical text and hash. */
export function freezePreRegistration(p: PreRegistration): FrozenPreRegistration {
  const problems = validatePreRegistration(p);
  if (problems.length > 0) throw new RangeError(`invalid pre-registration: ${problems.join("; ")}`);
  const canonical = canonicalJson(p);
  return {
    protocol: JSON.parse(canonical) as PreRegistration,
    canonical,
    hash: sha256Hex(canonical),
  };
}

/** Hash of a template (pins the committed templates in tests). */
export function templateHash(t: ProtocolTemplate): string {
  return sha256Hex(canonicalJson(t));
}

/** Throws unless the frozen object still matches its hash (nothing changed after freezing). */
export function assertFrozen(f: FrozenPreRegistration): void {
  const canonical = canonicalJson(f.protocol);
  if (canonical !== f.canonical || sha256Hex(canonical) !== f.hash) {
    throw new Error(
      "the pre-registration changed after it was frozen; freeze a new one (a new trial)",
    );
  }
}

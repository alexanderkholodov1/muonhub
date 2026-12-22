/**
 * @muonhub/physics
 *
 * Pure scientific calculations for charged-particle (MIP-type) data. No I/O — every function is a
 * pure transformation testable in isolation. Scientific basis: docs/science/THEORETICAL-FOUNDATION.md
 * (binding). Spec: specs/0085-physics-corrections. Every derived result carries `status` and
 * `provenance` (ADR-006).
 *
 *   Live time            : dead fraction from the cumulative counter; R = N / T_live      (§4)
 *   Barometric           : I = I₀ · exp((β/100)(P − P₀)), β in %/hPa, fitted per station (§8A)
 *   Counting statistics  : σ = √N on raw counts; hour-scale persistent deviations        (§10)
 *   Amplitude spectrum   : event-level histogram with saturation bin; Moyal MPV fit      (§6)
 */

export { PHYSICS_VERSION, provenance } from "./provenance.js";
export type { Interval, Provenance, ResultStatus } from "./provenance.js";

export {
  correctRateByLiveTime,
  correctRateByTau,
  deadFractionFromCounter,
  liveMsForMinute,
  minuteRate,
  uncorrectedRate,
} from "./live-time.js";
export type { CorrectedRate, CounterSample, DeadFractionResult } from "./live-time.js";

export { applyBarometricCorrection, betaToPercentPerHpa, fitBarometricBeta } from "./barometric.js";
export type {
  BarometricCorrectedRate,
  BarometricState,
  BetaFitOptions,
  BetaFitResult,
  HourlyPoint,
} from "./barometric.js";

export { detectHourScaleDeviations } from "./anomalies.js";
export type {
  AnomalyOptions,
  AnomalyResult,
  Baseline,
  Deviation,
  HourlyRate,
} from "./anomalies.js";

export { buildAmplitudeHistogram, fitMpv, mergeHistograms, moyalPdf } from "./spectrum.js";
export type { AmplitudeHistogram, AmplitudeUnit, Binning, MpvFit, Saturation } from "./spectrum.js";

export { suggestNoiseThreshold } from "./noise.js";
export type { NoiseOptions, ThresholdSuggestion } from "./noise.js";

export {
  countsZScore,
  effectiveSampleSize,
  poissonRelativeError,
  poissonSigma,
  robustBaseline,
  sigmaBand,
} from "./statistics.js";
export type { RobustBaseline } from "./statistics.js";

export { buildCorrectedRateInsights } from "./insights.js";
export type {
  CorrectedRateInsights,
  CorrectedRateInsightsOptions,
  InsightHour,
} from "./insights.js";

export { rateToFlux } from "./flux.js";

// ── Science toolkit (spec 0095) ─────────────────────────────────────────────────────────────────
export { chiSquareSurvival, gammaP, gammaQ, lnGamma } from "./special.js";
export { alignSeries, binSeries } from "./align.js";
export type { AlignedSeries, AlignOptions, BinValue, MinuteCounts } from "./align.js";
export { NORMALIZATION_UNITS, normalizeSeries } from "./normalize.js";
export type { Normalization, NormalizedPoint, NormalizedSeries } from "./normalize.js";
export {
  blandAltman,
  chiSquareCompatibility,
  correlationTest,
  crossCorrelation,
  differenceSeries,
  diurnalProfile,
  effectiveSampleSizePair,
  pearson,
  ranks,
  ratioSeries,
  rollingCorrelation,
  spearman,
} from "./compare.js";
export type {
  BlandAltmanResult,
  ChiSquareResult,
  CorrelationResult,
  DiurnalBin,
  LagCorrelation,
  RollingPoint,
  ValuePoint,
} from "./compare.js";
export { delayHistogram, findCoincidences, patternChannels, scanWindows } from "./coincidence.js";
export type {
  CoincidenceOptions,
  CoincidenceResult,
  DelayHistogram,
  EventChannel,
  HitPattern,
  ObservationWindow,
  WindowScan,
} from "./coincidence.js";
export {
  assemblyExpectation,
  fluxPerCm2,
  gaussLegendre,
  opposedRectanglesViewFactor,
  pairAcceptance,
  singleAcceptanceCos2,
} from "./geometry.js";
export type { AssemblyExpectation, FluxResult, PairAcceptance, Plate } from "./geometry.js";
export { suggestNoiseThresholdFromHistogram } from "./noise.js";
export {
  CALIBRATION_PARAMETERS,
  mergeProposals,
  proposeBeta,
  proposeMpv,
  proposeNoiseThreshold,
} from "./calibration-routines.js";
export type {
  BetaResidual,
  CalibrationProposal,
  MergeResult,
  ParameterProposal,
  StoredParameter,
} from "./calibration-routines.js";
export { binZScores, qualityStats, rollingStats } from "./quality.js";
export type { QualityStats, RollingStat, ZScorePoint } from "./quality.js";
export { cardToCsvComments, makeCard, tableToCsv } from "./card.js";
export type { CardInput, ParameterCard } from "./card.js";
export { applyRecipe } from "./recipe.js";
export type {
  DerivedPoint,
  NotApplied,
  RecipeCalibration,
  RecipeHour,
  RecipeInput,
  RecipeMinute,
  RecipeResult,
} from "./recipe.js";
export {
  autocorrelation,
  blockLengthRule,
  circularBlockBootstrap,
  createPhaseSurrogates,
  createSeededRng,
  dft,
  pearsonCorrelation,
  periodogram,
  phaseRandomizedSurrogate,
  surrogateGenerator,
  surrogateTest,
} from "./surrogates.js";
export type {
  SurrogateMethod,
  SurrogateTestOptions,
  SurrogateTestResult,
  Uniform,
} from "./surrogates.js";
export { median } from "./math.js";

export { simultaneousDeviations } from "./simultaneous.js";
export type { SimultaneousOptions, SimultaneousResult, SimultaneousRun } from "./simultaneous.js";
export { MIN_LEARN_HOURS, learnRate } from "./learned-rate.js";
export type { LearnedRate, LearnHour } from "./learned-rate.js";

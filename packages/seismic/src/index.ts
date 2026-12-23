/**
 * @muonhub/seismic — the seismic channel (spec 0097), pure and without I/O.
 *
 *   recipe / features : per-minute features and the STA/LTA catalogue (versioned recipe)
 *   verify            : recompute-and-compare of stored features
 *   alignment         : device counter → host → corrected time; minute joins with clock uncertainty
 *   systematics       : vibration / event / tilt flags beside the particle rate
 *   regression        : OLS on pressure, temperature, NMDB with residual checks
 *   protocol          : pre-registration, freezing (SHA-256), the exploratory correlation run
 *   fdsn              : FDSN query builders, miniSEED 2 decoder, StationXML essentials
 *
 * Exploratory science only: nothing here forecasts earthquakes.
 */
export { SEISMIC_FEATURE_RECIPE, withinTolerance } from "./recipe.js";
export type { FeatureRecipe } from "./recipe.js";
export { BiquadCascade, bandPassSections, cascadeGain, highPass, lowPass } from "./biquad.js";
export type { BiquadCoefficients } from "./biquad.js";
export {
  ChannelProcessor,
  FrameProcessor,
  MINUTE_MS,
  computeFrameFeatures,
  emptyChannelOutput,
  emptyFrameOutput,
} from "./features.js";
export type {
  CatalogueEvent,
  ChannelMinuteFeatures,
  ChannelOutput,
  DiscardReason,
  FrameOutput,
  GapCause,
  GapInterval,
  MinuteDiscard,
  MinuteFeatures,
} from "./features.js";
export { verifyFeatures } from "./verify.js";
export type { FeatureMismatch, VerificationReport } from "./verify.js";
export {
  CounterUnwrapper,
  type CounterReading,
  alignMinutes,
  correctedTime,
  deviceToHostTime,
  timeUncertaintyMs,
} from "./alignment.js";
export type { AlignedRow, SessionAnchor, TimeProvenanceLike } from "./alignment.js";
export { flagSystematics, relativeThresholds } from "./systematics.js";
export type {
  SeismicMinuteLike,
  SystematicsFlag,
  SystematicsReason,
  SystematicsThresholds,
  Threshold,
} from "./systematics.js";
export { ols } from "./regression.js";
export type { OlsResult } from "./regression.js";
export { canonicalJson } from "./protocol/canonical.js";
export { sha256Hex, utf8Bytes } from "./protocol/sha256.js";
export {
  assertFrozen,
  familySize,
  freezePreRegistration,
  instantiateProtocol,
  lagValues,
  observableLabel,
  templateHash,
  validatePreRegistration,
} from "./protocol/preregistration.js";
export type {
  Covariate,
  FrozenPreRegistration,
  PreRegistration,
  ProtocolTemplate,
  SeismicFeature,
  SeismicObservable,
} from "./protocol/preregistration.js";
export {
  EXPLORATORY_TEMPLATE_V1,
  EXPLORATORY_TEMPLATE_V2,
  PROTOCOL_TEMPLATES,
} from "./protocol/preregistrations.js";
export {
  HONESTY_NOTICE,
  binInputs,
  laggedStatistic,
  runExploratoryCorrelation,
} from "./protocol/correlation.js";
export type {
  BinnedSeries,
  CorrelationInput,
  CorrelationResult,
  ParticleMinuteLike,
  ReferencePoint,
  Trial,
} from "./protocol/correlation.js";
export {
  ENCODINGS,
  MiniseedError,
  decodeMiniseed,
  decodeRecord,
  decodeSteim,
  mergeRecords,
  sampleRateFromFactors,
} from "./fdsn/miniseed.js";
export type { MiniseedEncoding, MiniseedRecord, Trace } from "./fdsn/miniseed.js";
export { parseXml, readStationXml } from "./fdsn/stationxml.js";
export type {
  StationXmlChannel,
  StationXmlNetwork,
  StationXmlStation,
  XmlElement,
} from "./fdsn/stationxml.js";
export {
  FDSN_ATTRIBUTION,
  FDSN_NODES,
  MAX_DATASELECT_MS,
  buildDataselectUrl,
  buildStationUrl,
  fdsnTime,
  fetchMiniseedBytes,
} from "./fdsn/query.js";
export type { DataselectQuery, FdsnNode, FetchLike, StationQuery } from "./fdsn/query.js";

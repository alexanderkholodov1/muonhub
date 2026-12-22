/**
 * Data layer v2 (specs 0083 and 0084). Exported from the package as the `v2` namespace.
 */
export type {
  AuthApi,
  AuthUser,
  DataProviderV2,
  DaySummariesApi,
  DeviceMetadataPatch,
  DevicesApi,
  IdentityApi,
  LiveApi,
  MinutesApi,
  PruneResult,
  SessionRestoreApi,
  SessionEnd,
  StationMetadataPatch,
  StationOwnerPatch,
  StationsApi,
  StatusApi,
  StreamsApi,
  SubscriptionHandlers,
  Unsubscribe,
  WriteMinutesResult,
} from "./interface.js";
export { HISTORY_SINCE_MIN, streamSince } from "./interface.js";
export type { CreateStreamOptions } from "./interface.js";
export { DataProviderError, mapError, guard, withDeadline, DEFAULT_TIMEOUT_MS } from "./errors.js";
export type { DataErrorCode, PartialProgress } from "./errors.js";
export type { ListResult, Page, Quarantine, QuarantineEntry } from "./quarantine.js";
export { QUARANTINE_SAMPLE_LIMIT } from "./quarantine.js";
export {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  iteratePages,
  type MinuteRangeQuery,
} from "./pagination.js";
export { LIVE_RETENTION_MS } from "./live-window.js";
export {
  buildPublicStation,
  buildStationAccess,
  newStationId,
  newStreamId,
  newTransferId,
  randomId,
} from "./public-station.js";
export { createFirebaseProviderV2 } from "./firebase-provider.js";
export type { FirebaseV2Config, HostPort } from "./firebase-provider.js";
export { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";
export { SAMPLED_MINUTES_PATH, SEISMIC_EVENTS_PATH, createSampledApi } from "./sampled.js";
export type { SampledApi, SampledIo } from "./sampled.js";
export type { FaultKind, MemoryFault, MemoryProviderOptions } from "./memory-provider.js";
export type { ScienceApi } from "./science-api.js";
export { memoryCatalogue, firebaseCatalogue, newCatalogueId } from "./catalogue.js";
export type { CatalogueApi } from "./catalogue.js";
export {
  memoryOperations,
  firebaseOperations,
  newOperationsId,
  AUDIT_PAGE_MAX,
  ANNOUNCEMENTS_MAX,
  RECENT_SIGN_IN_MS,
} from "./operations.js";
export type { OperationsApi, AuditQuery, StationFate } from "./operations.js";
export { RESTORE_WINDOW_MS, type OwnershipApi } from "./ownership.js";
export { connectOwnStorage, type OwnStorage, type OwnStorageConfig } from "./own-storage.js";
export type { RawPieceResult, RawPieceUpload, StorageApi, StorageOverview } from "./storage.js";
export type { FlagsApi, FlagsSnapshot } from "./flags.js";
export type { NotificationsApi } from "./notifications.js";
export { defaultFlags, FLAGS_FETCH_INTERVAL_MS } from "./flags.js";

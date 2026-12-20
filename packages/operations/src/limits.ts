/**
 * The Spark (no-cost) limits MuonHub designs against (ADR-005 §4, spec 0099 FR1).
 *
 * Units are taken as the official pages write them: "GB" as 10^9 bytes (the smaller reading, so the
 * monitor errs early), "GiB" as 2^30 bytes.
 */

export type ResourceId =
  | "rtdbStorageBytes"
  | "rtdbDownloadBytesMonth"
  | "rtdbConnectionsPeak"
  | "firestoreStorageBytes"
  | "firestoreReadsDay"
  | "firestoreWritesDay"
  | "firestoreDeletesDay"
  | "firestoreEgressBytesMonth"
  | "hostingStorageBytes"
  | "hostingTransferBytesDay"
  | "authMonthlyActiveUsers";

/**
 * How a figure behaves: a stored `total` that grows over time; a counter that restarts every `day`
 * or `month` (UTC for Firestore and Hosting, the billing month for RTDB); a `peak` measured at an
 * instant.
 */
export type Period = "total" | "day" | "month" | "peak";

export interface ResourceLimit {
  readonly id: ResourceId;
  readonly limit: number;
  readonly unit: "bytes" | "count";
  readonly period: Period;
}

const GB = 1e9;
const GIB = 2 ** 30;

export const SPARK_LIMITS: readonly ResourceLimit[] = [
  { id: "rtdbStorageBytes", limit: 1 * GB, unit: "bytes", period: "total" },
  { id: "rtdbDownloadBytesMonth", limit: 10 * GB, unit: "bytes", period: "month" },
  { id: "rtdbConnectionsPeak", limit: 100, unit: "count", period: "peak" },
  { id: "firestoreStorageBytes", limit: 1 * GIB, unit: "bytes", period: "total" },
  { id: "firestoreReadsDay", limit: 50_000, unit: "count", period: "day" },
  { id: "firestoreWritesDay", limit: 20_000, unit: "count", period: "day" },
  { id: "firestoreDeletesDay", limit: 20_000, unit: "count", period: "day" },
  { id: "firestoreEgressBytesMonth", limit: 10 * GIB, unit: "bytes", period: "month" },
  { id: "hostingStorageBytes", limit: 10 * GB, unit: "bytes", period: "total" },
  { id: "hostingTransferBytesDay", limit: 360e6, unit: "bytes", period: "day" },
  { id: "authMonthlyActiveUsers", limit: 50_000, unit: "count", period: "month" },
];

export const RESOURCE_IDS: readonly ResourceId[] = SPARK_LIMITS.map((l) => l.id);

export function limitOf(id: ResourceId): ResourceLimit {
  const found = SPARK_LIMITS.find((l) => l.id === id);
  // Unreachable for a typed id; kept so a corrupted table fails loudly instead of returning junk.
  if (found === undefined) throw new Error(`no limit for ${id}`);
  return found;
}

export type Status = "healthy" | "warning" | "critical";

export interface Thresholds {
  /** Fraction of the limit at which the status turns `warning` (inclusive). */
  readonly warning: number;
  /** Fraction of the limit at which the status turns `critical` (inclusive). */
  readonly critical: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { warning: 0.7, critical: 0.9 };

export function statusOf(fraction: number, thresholds: Thresholds = DEFAULT_THRESHOLDS): Status {
  if (!(thresholds.warning > 0 && thresholds.warning < thresholds.critical)) {
    throw new RangeError("thresholds must satisfy 0 < warning < critical");
  }
  if (fraction >= thresholds.critical) return "critical";
  if (fraction >= thresholds.warning) return "warning";
  return "healthy";
}

/** Shapes shared by every external source (spec 0100). */

export type SourceId = "swpcKp" | "gfzKp" | "kyotoDst" | "nmdb" | "donkiGst";

export interface ExternalPoint {
  /** Start of the interval the value describes (epoch ms, UTC). */
  readonly t: number;
  readonly v: number;
  /** Its 1σ counting uncertainty, when known. */
  readonly sigma?: number;
}

export interface ExternalSeries {
  readonly source: SourceId;
  /** What the values are: "Kp", "Dst", or a neutron-monitor station code such as "OULU". */
  readonly key: string;
  readonly unit: "index" | "nT" | "counts/s";
  /** Nominal spacing of the points (ms). */
  readonly cadenceMs: number;
  /**
   * Sorted by time, one point per interval; missing values are left out, never invented. Empty only
   * for a station without values in a file where others have them.
   */
  readonly points: readonly ExternalPoint[];
  /** Values the source marked missing or that were not finite numbers. */
  readonly skipped: number;
}

export interface ExternalEvent {
  readonly source: SourceId;
  readonly kind: "geomagneticStorm";
  readonly id: string;
  readonly start: number;
  /** Highest Kp reported for the event, when the source gives it. */
  readonly maxKp?: number;
  readonly link?: string;
}

export type ExternalErrorCode = "unexpected-shape" | "empty" | "too-large" | "http";

/** Input that is not what the source publishes is refused, never coerced into something else. */
export class ExternalDataError extends Error {
  constructor(
    readonly code: ExternalErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ExternalDataError";
  }
}

export const HOUR_MS = 3_600_000;

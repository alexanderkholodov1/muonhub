/**
 * The RTDB growth MuonHub itself expects (spec 0099 FR3): active streams × one compact minute record
 * per minute. An estimate from declared sizes (DATA-MODEL: a minute record is ≈ 100–150 bytes),
 * shown beside the measured trend so a gap between them is visible.
 */
import { DAY_MS } from "./runway.js";

/** The upper end of the declared size of one per-minute record in RTDB. */
export const DEFAULT_MINUTE_RECORD_BYTES = 150;

export interface ExpectedLoad {
  readonly activeStreams: number;
  readonly bytesPerMinuteRecord: number;
  readonly bytesPerDay: number;
  readonly bytesPerYear: number;
}

export function expectedRtdbGrowth(
  activeStreams: number,
  bytesPerMinuteRecord: number = DEFAULT_MINUTE_RECORD_BYTES,
): ExpectedLoad {
  if (!Number.isInteger(activeStreams) || activeStreams < 0) {
    throw new RangeError("activeStreams must be a non-negative integer");
  }
  if (!(bytesPerMinuteRecord > 0)) throw new RangeError("bytesPerMinuteRecord must be positive");
  const bytesPerDay = activeStreams * bytesPerMinuteRecord * (DAY_MS / 60_000);
  return { activeStreams, bytesPerMinuteRecord, bytesPerDay, bytesPerYear: bytesPerDay * 365 };
}

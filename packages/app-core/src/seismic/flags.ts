import type { v2 } from "@muonhub/shared";
import { flagSystematics, relativeThresholds, type SystematicsReason } from "@muonhub/seismic";

export const REASONS: readonly SystematicsReason[] = [
  "vibration",
  "event",
  "tilt",
  "no-signal",
  "no-seismic-data",
  "warmup",
];

/** Counts of flagged minutes per reason. */
export function countFlags(
  particle: readonly v2.MinuteRecord[],
  seismic: readonly v2.SampledMinuteRecord[],
): Record<SystematicsReason, number> {
  const counts = Object.fromEntries(REASONS.map((r) => [r, 0])) as Record<
    SystematicsReason,
    number
  >;
  const flags = flagSystematics(
    particle.map((m) => m.ts),
    seismic,
    relativeThresholds(seismic),
  );
  for (const f of flags) for (const r of f.reasons) counts[r] += 1;
  return counts;
}

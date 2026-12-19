/**
 * Pure helpers of the sampled-stream views (spec 0097 FR12): chart series per feature with gaps
 * where a minute is missing or a value is absent (never 0), coverage of the range, and the
 * device-type check that sends a stream to the sampled view.
 */
import { v2 } from "@muonhub/shared";

export const MINUTE_MS = 60_000;

export type SampledFeature = "rms" | "bandRms" | "peak" | "mean" | "triggers";
export const SAMPLED_FEATURES: readonly SampledFeature[] = [
  "bandRms",
  "rms",
  "peak",
  "mean",
  "triggers",
];

/** True when the device's type is a sampled type (the seismic sensor). */
export function isSampledDeviceType(deviceTypeId: string | undefined): boolean {
  if (deviceTypeId === undefined) return false;
  return v2.BUILTIN_DEVICE_TYPES.find((t) => t.id === deviceTypeId)?.sampling !== undefined;
}

/**
 * One value per minute of `[fromTs, toTs)` for a channel's feature; null where the minute is not
 * stored or the value is absent (warm-up), so the chart breaks there instead of drawing 0.
 */
export function featureSeries(
  minutes: readonly v2.SampledMinuteRecord[],
  channel: number,
  feature: SampledFeature,
  fromTs: number,
  toTs: number,
): { x: number[]; y: (number | null)[] } {
  const byTs = new Map(minutes.map((m) => [m.ts, m]));
  const x: number[] = [];
  const y: (number | null)[] = [];
  for (let ts = fromTs; ts < toTs; ts += MINUTE_MS) {
    x.push(ts / 1000);
    const c = byTs.get(ts)?.channels.find((ch) => ch.channel === channel);
    const v = c?.[feature];
    y.push(v === undefined ? null : v);
  }
  return { x, y };
}

/** Complete minutes stored over the minutes of the range, in percent (0 for an empty range). */
export function sampledCoverage(
  minutes: readonly { ts: number }[],
  fromTs: number,
  toTs: number,
): number {
  const span = Math.max(0, Math.round((toTs - fromTs) / MINUTE_MS));
  if (span === 0) return 0;
  const inside = minutes.filter((m) => m.ts >= fromTs && m.ts < toTs).length;
  return (100 * inside) / span;
}

/** Channels present in the records, ascending. */
export function channelsOf(minutes: readonly v2.SampledMinuteRecord[]): number[] {
  const set = new Set<number>();
  for (const m of minutes) for (const c of m.channels) set.add(c.channel);
  return [...set].sort((a, b) => a - b);
}

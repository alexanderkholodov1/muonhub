/**
 * The seismometer as a systematics channel (spec 0097 FR6; B-SE-04). Particle-rate minutes are
 * flagged when the aligned seismic minute shows vibration (band-limited RMS above a threshold),
 * an event onset, or a tilt proxy. Flags describe; they never alter or remove data (ADR-006).
 *
 * The tilt proxy is the shift of a horizontal channel's minute mean from its median over the
 * analysed range, in counts: a long-period seismometer's DC level moves with tilt, but also with
 * temperature and drift, so a flag is a reason to look, not a measured tilt angle.
 */
import type { ChannelMinuteFeatures } from "./features.js";

export interface SeismicMinuteLike {
  readonly ts: number;
  readonly channels: readonly ChannelMinuteFeatures[];
}

export interface SystematicsThresholds {
  /** Band-limited RMS (counts) above which a minute is flagged as vibration. */
  readonly bandRms: Threshold;
  /** Shift (counts) of a horizontal channel's mean from its median that flags tilt. */
  readonly tiltCounts: Threshold;
  /** Channel indices treated as horizontal for the tilt proxy. */
  readonly horizontalChannels: readonly number[];
  /** Flag minutes with at least one STA/LTA event onset. */
  readonly events: boolean;
}

export type SystematicsReason =
  | "vibration"
  | "event"
  | "tilt"
  /** The sensor printed one constant value: disconnected or dead, not a quiet place. */
  | "no-signal"
  | "no-seismic-data"
  | "warmup";

/** One threshold for every channel, or one per channel (a channel without its own has none). */
export type Threshold = number | Readonly<Record<number, number>>;

const thresholdOf = (t: Threshold, channel: number): number =>
  typeof t === "number" ? t : (t[channel] ?? Number.POSITIVE_INFINITY);

export interface SystematicsFlag {
  readonly ts: number;
  readonly reasons: SystematicsReason[];
  readonly detail: string[];
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/**
 * Flags for each particle-rate minute `ts` in `particleTs`, from the seismic minutes. A particle
 * minute without a seismic minute is flagged `no-seismic-data` (unknown, not clean).
 */
export function flagSystematics(
  particleTs: readonly number[],
  seismic: readonly SeismicMinuteLike[],
  t: SystematicsThresholds,
): SystematicsFlag[] {
  const byTs = new Map(seismic.map((m) => [m.ts, m]));
  const medians = new Map<number, number>();
  for (const ch of t.horizontalChannels) {
    const means = seismic.flatMap((m) =>
      m.channels.filter((c) => c.channel === ch).map((c) => c.mean),
    );
    if (means.length > 0) medians.set(ch, median(means));
  }
  return particleTs.map((ts) => {
    const m = byTs.get(ts);
    if (m === undefined)
      return { ts, reasons: ["no-seismic-data"], detail: ["no complete seismic minute"] };
    const reasons = new Set<SystematicsReason>();
    const detail: string[] = [];
    for (const c of m.channels) {
      const bandRms = thresholdOf(t.bandRms, c.channel);
      const tilt = thresholdOf(t.tiltCounts, c.channel);
      if (c.min === c.max) {
        reasons.add("no-signal");
        detail.push(`channel ${c.channel}: one constant value (${c.min})`);
      }
      if (c.warmup) {
        reasons.add("warmup");
        detail.push(`channel ${c.channel}: warm-up, band-limited values absent`);
      }
      if (c.bandRms !== undefined && c.bandRms > bandRms) {
        reasons.add("vibration");
        detail.push(`channel ${c.channel}: band RMS ${c.bandRms.toFixed(2)} > ${bandRms}`);
      }
      if (t.events && c.triggers !== undefined && c.triggers > 0) {
        reasons.add("event");
        detail.push(`channel ${c.channel}: ${c.triggers} event onset(s)`);
      }
      const med = medians.get(c.channel);
      if (med !== undefined && Math.abs(c.mean - med) > tilt) {
        reasons.add("tilt");
        detail.push(
          `channel ${c.channel}: mean shifted ${(c.mean - med).toFixed(1)} counts from the median (> ${tilt})`,
        );
      }
    }
    return { ts, reasons: [...reasons], detail };
  });
}

/**
 * Thresholds relative to the series itself, for a station without calibrated ones: vibration above
 * `factor` × the median band RMS of that channel in the range, tilt above `factor` × the median absolute deviation
 * of each horizontal channel's mean (at least 1 count). Sensor gain differs between stations, so an
 * absolute threshold has no meaning until the station's own is set; these are a starting point.
 */
export function relativeThresholds(
  seismic: readonly SeismicMinuteLike[],
  horizontalChannels: readonly number[] = [1, 2],
  factor = 5,
): SystematicsThresholds {
  const perChannel = (pick: (c: ChannelMinuteFeatures) => number | undefined) => {
    const out = new Map<number, number[]>();
    for (const m of seismic)
      for (const c of m.channels) {
        const v = pick(c);
        if (v !== undefined) {
          const list = out.get(c.channel);
          if (list === undefined) out.set(c.channel, [v]);
          else list.push(v);
        }
      }
    return out;
  };
  const bandRms: Record<number, number> = {};
  for (const [ch, values] of perChannel((c) => c.bandRms)) bandRms[ch] = factor * median(values);
  const tiltCounts: Record<number, number> = {};
  for (const [ch, means] of perChannel((c) => c.mean)) {
    if (!horizontalChannels.includes(ch)) continue;
    const med = median(means);
    tiltCounts[ch] = Math.max(1, factor * median(means.map((v) => Math.abs(v - med))));
  }
  return { bandRms, tiltCounts, horizontalChannels: [...horizontalChannels], events: true };
}

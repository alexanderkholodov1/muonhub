/** The state of the live source and the replay of its events, without polling or drawing. */
import type { MinuteRecord, ParticleEvent } from "./live-feed.js";

/**
 * - `connecting`: no answer yet;
 * - `live`: the detector sent an event in the last few minutes;
 * - `quiet`: the source answers but the detector has sent nothing recently;
 * - `unavailable`: the source cannot be reached.
 */
export type FeedStatus = "connecting" | "live" | "quiet" | "unavailable";

export const EVENT_POLL_MS = 10_000;
/** No event for this long means the detector is not sending now. */
export const QUIET_AFTER_MS = 3 * 60_000;
/** Replay margin over the polling period, so events arrive before their replay time. */
const REPLAY_MARGIN_MS = EVENT_POLL_MS + 5_000;
const MAX_REPLAY_DELAY_MS = 60_000;

/** Minutes merged by start (newer records replace older ones), oldest first, at most `keep`. */
export function mergeMinutes(
  previous: readonly MinuteRecord[],
  incoming: readonly MinuteRecord[],
  keep: number,
): MinuteRecord[] {
  const byStart = new Map<number, MinuteRecord>();
  for (const m of previous) byStart.set(m.start, m);
  for (const m of incoming) byStart.set(m.start, m);
  return [...byStart.values()].sort((a, b) => a.start - b.start).slice(-keep);
}

/**
 * Events counted so far in the minute being replayed: those detected since the start of that minute
 * and already replayed (detection + delay ≤ now). Null until the replay delay is known.
 */
export function replayedMinuteCount(
  events: readonly ParticleEvent[],
  delayMs: number | null,
  now: number,
): { minuteStart: number; count: number } | null {
  if (delayMs === null) return null;
  const replayed = now - delayMs;
  const minuteStart = Math.floor(replayed / 60_000) * 60_000;
  let count = 0;
  for (const e of events) if (e.ts >= minuteStart && e.ts <= replayed) count++;
  return { minuteStart, count };
}

export function statusFor(newestEventTs: number | null, now: number): FeedStatus {
  return newestEventTs !== null && now - newestEventTs <= QUIET_AFTER_MS ? "live" : "quiet";
}

/** The delay that keeps the replay just behind the polling: never less than the margin. */
export function replayDelayFor(newestEventTs: number, now: number): number {
  return Math.min(Math.max(now - newestEventTs, 0) + REPLAY_MARGIN_MS, MAX_REPLAY_DELAY_MS);
}

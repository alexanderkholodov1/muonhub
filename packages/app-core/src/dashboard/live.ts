/** Pure helpers of the live window (spec 0094 FR1). */
import type { v2 } from "@muonhub/shared";

/** Events of the last `windowMs`, oldest first, and their count in bins of `binMs`. */
export function liveWindow(
  events: readonly v2.LiveEvent[],
  now: number,
  windowMs: number,
  binMs: number,
): { events: v2.LiveEvent[]; x: number[]; counts: number[] } {
  const end = Math.floor(now / binMs) * binMs;
  const from = end - windowMs;
  const inside = events.filter((e) => e.t >= from && e.t <= now).sort((a, b) => a.t - b.t);
  const bins = Math.round(windowMs / binMs);
  const counts = new Array<number>(bins).fill(0);
  for (const e of inside) {
    const i = Math.floor((e.t - from) / binMs);
    // The bin still being filled is not drawn: it would always look low.
    if (i < bins) counts[i] = (counts[i] ?? 0) + 1;
  }
  return { events: inside, x: counts.map((_, i) => (from + i * binMs) / 1000), counts };
}

/** Ranges of days as a person picks them, in the local time zone. */
import type { v2 } from "@muonhub/shared";
import { MINUTE_MS } from "./series.js";

const DAY_MS = 86_400_000;

/** Local calendar day `YYYY-MM-DD` of a time. */
export const dayInput = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Start of a local calendar day given as `YYYY-MM-DD`, or null when it is not a valid date. */
export const dayStart = (value: string): number | null => {
  const [y, m, d] = value.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  const ms = new Date(y, m - 1, d).getTime();
  return Number.isNaN(ms) ? null : ms;
};

/** The first week of an imported recording, from its sessions; null for a live one. */
export function importedDays(
  meta: { stream: v2.Stream; sessions: readonly v2.Session[] } | null,
): { from: string; to: string } | null {
  if (meta === null || meta.stream.origin !== "import" || meta.sessions.length === 0) return null;
  const from = Math.min(...meta.sessions.map((s) => s.startedAt));
  const end = Math.max(...meta.sessions.map((s) => s.endedAt ?? s.startedAt));
  return { from: dayInput(from), to: dayInput(Math.min(end, from + 6 * DAY_MS)) };
}

/**
 * The range of two days, both included: it ends at the start of the next day, never in the future. Null when
 * they are not dates or not in order.
 */
export function daysRange(
  from: string,
  to: string,
  now: number,
): { fromTs: number; toTs: number } | null {
  const fromTs = dayStart(from);
  const last = dayStart(to);
  if (fromTs === null || last === null) return null;
  const toTs = Math.min(last + DAY_MS, Math.floor(now / MINUTE_MS) * MINUTE_MS);
  return fromTs < toTs ? { fromTs, toTs } : null;
}

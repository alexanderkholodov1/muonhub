/**
 * Integrity job (spec 0105 FR5), pure and read-only: it reports disagreements, it never repairs
 * (ADR-006). Per stream and day, the complete minutes against the day summary's hours; and every
 * RTDB mirror marked `history` whose Firestore stream is not labelled `origin: "import"`.
 */
import type { v2 } from "@muonhub/shared";

export interface Finding {
  streamId: string;
  what: string;
}

const HOUR_MS = 3_600_000;

/** One UTC day of one stream: its minutes (`ts`, `n`) and its day summary, if any. */
export function dayFindings(
  streamId: string,
  minutes: readonly { ts: number; n: number }[],
  summary: v2.DaySummary | null,
): Finding[] {
  const byHour = new Map<number, { minutes: number; n: number }>();
  for (const m of minutes) {
    const h = Math.floor(m.ts / HOUR_MS) * HOUR_MS;
    const cur = byHour.get(h) ?? { minutes: 0, n: 0 };
    byHour.set(h, { minutes: cur.minutes + 1, n: cur.n + m.n });
  }
  const out: Finding[] = [];
  const hours = summary === null ? [] : Object.values(summary.hours);
  const summarized = new Set<number>();
  for (const entry of hours) {
    summarized.add(entry.hourStart);
    const actual = byHour.get(entry.hourStart);
    const at = new Date(entry.hourStart).toISOString().slice(0, 13);
    if (actual === undefined) {
      out.push({ streamId, what: `${at}h: summarized, but no minute is stored` });
    } else if (actual.minutes !== entry.completeMinutes || actual.n !== entry.n) {
      out.push({
        streamId,
        what: `${at}h: summary says ${String(entry.completeMinutes)} minutes / ${String(entry.n)} events, stored ${String(actual.minutes)} / ${String(actual.n)}`,
      });
    }
  }
  for (const [h, actual] of byHour) {
    if (!summarized.has(h)) {
      const at = new Date(h).toISOString().slice(0, 13);
      out.push({ streamId, what: `${at}h: ${String(actual.minutes)} minutes stored, no summary` });
    }
  }
  return out;
}

/** Mirrors that admit old minutes for a stream that does not say it is a history stream. */
export function mirrorFindings(
  mirrors: readonly { streamId: string; history: boolean }[],
  streams: ReadonlyMap<string, v2.Stream>,
): Finding[] {
  return mirrors
    .filter((m) => m.history && streams.get(m.streamId)?.origin !== "import")
    .map((m) => ({
      streamId: m.streamId,
      what: "the mirror admits past minutes (history) but the stream is not labelled as imported",
    }));
}

/** The day before `now`, UTC, as `YYYY-MM-DD`, with its bounds. */
export function yesterday(now: number): { day: string; from: number; to: number } {
  const to = Math.floor(now / 86_400_000) * 86_400_000;
  const from = to - 86_400_000;
  return { day: new Date(from).toISOString().slice(0, 10), from, to };
}

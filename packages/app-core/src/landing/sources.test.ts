/** What is asked of the live source and of v5's public profiles, and what is made of the answers. */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LIVE_SOURCE,
  V5_PROFILES,
  fetchEvents,
  fetchMinutes,
  fetchRecentEvents,
  fetchSessionMinutes,
} from "./live-feed.js";
import { fetchV5Detectors } from "./v5-detectors.js";

afterEach(() => void vi.unstubAllGlobals());
const signal = new AbortController().signal;

/** Answers by path; everything asked is kept. An unknown path answers null, as Firebase does. */
function answer(byPath: Record<string, unknown>, status = 200): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(decodeURIComponent(url));
    const path = decodeURIComponent(url.slice(V5_PROFILES.length).split(".json")[0] ?? "");
    return new Response(JSON.stringify(byPath[path] ?? null), { status });
  });
  return asked;
}
const live = LIVE_SOURCE.base.slice(V5_PROFILES.length);

describe("the live source", () => {
  it("asks for the latest events first, then only for newer ones", async () => {
    const asked = answer({ [`${live}/realtime`]: { 5: { ts: 5, sipm: 2 }, 7: { ts: 7 } } });
    expect(await fetchEvents(null, signal)).toEqual([
      { ts: 5, amplitude: 2 },
      { ts: 7, amplitude: 0 },
    ]);
    expect(asked[0]).toContain("limitToLast=120");
    expect((await fetchEvents(5, signal)).map((e) => e.ts)).toEqual([7]);
    expect(asked[1]).toContain('startAt="6"');
    expect(await fetchRecentEvents(9, signal)).toHaveLength(2);
    expect(asked[2]).toContain("limitToLast=9");
  });

  it("reads the minutes of the newest session, and none when there is no session", async () => {
    answer({
      [`${live}/sessions`]: { session_9: true, session_10: true },
      [`${live}/sessions/session_10/minutes`]: { 60: { ec: 3 } },
    });
    expect((await fetchMinutes(5, signal)).map((m) => m.count)).toEqual([3]);
    answer({});
    expect(await fetchMinutes(5, signal)).toEqual([]);
  });

  it("fails when the source does, so that no answer is never shown as no particles", async () => {
    answer({}, 503);
    await expect(fetchEvents(null, signal)).rejects.toThrow("503");
    await expect(fetchSessionMinutes("a", "s", 1, signal)).rejects.toThrow("503");
    await expect(fetchV5Detectors(signal)).rejects.toThrow("503");
  });
});

describe("v5's public detectors", () => {
  it("leaves private profiles out, and never reads a profile's root", async () => {
    const start = 1_760_000_000_000;
    const now = Date.now();
    const asked = answer({
      "": { roof: true, hidden: true, empty: true },
      "/hidden/visibility": "private",
      "/roof/name": "Roof",
      "/roof/latest/ts": now,
      "/roof/sessions": { [`session_${String(start)}`]: true },
      [`/roof/sessions/session_${String(start)}/minutes`]: {
        [start / 1000]: { ec: 4 },
        [start / 1000 + 60]: { ec: 6 },
      },
      "/empty/meta/name": "Empty",
    });
    expect(await fetchV5Detectors(signal)).toEqual([
      {
        key: "roof",
        name: "Roof",
        live: true,
        lastDataTs: now,
        sessions: 1,
        firstDataTs: start,
        recentCounts: [4, 6],
        lastSession: `session_${String(start)}`,
      },
      {
        key: "empty",
        name: "Empty",
        live: false,
        lastDataTs: null,
        sessions: 0,
        firstDataTs: null,
        recentCounts: [],
        lastSession: null,
      },
    ]);
    expect(asked.filter((u) => /profiles\/[^/]+\.json/.test(u))).toEqual([]);
  });
});

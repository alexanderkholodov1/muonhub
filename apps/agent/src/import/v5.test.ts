/** Spec 0111: the streaming reader, and what of a v5 profile is imported. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import { openLocalStore } from "../store/sqlite.js";
import { walkJson } from "./json-walk.js";
import { listV5Profiles, stageV5 } from "./v5.js";

const dir = mkdtempSync(join(tmpdir(), "muonhub-v5-"));
const open: (() => void)[] = [];
afterAll(() => {
  for (const close of open) close();
  rmSync(dir, { recursive: true, force: true });
});

async function* pieces(text: string, size: number): AsyncIterable<string> {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}

describe("walkJson", () => {
  const value = {
    'k"1\\': { a: [1, -2.5e3, true, null, 'x,}]\\"'], b: {} },
    list: [{ a: 7 }, []],
    ["é"]: "ñ",
  };
  it("hands over the same values as JSON.parse, however the text is cut", async () => {
    const text = JSON.stringify(value, null, 1);
    for (const size of [1, 2, 3, 7, 1000]) {
      const top: Record<string, unknown> = {};
      const leaves: unknown[] = [];
      await walkJson(
        pieces(text, size),
        (p) => p.length === 1,
        (p, v) => void (top[p[0]?.key ?? ""] = v),
      );
      await walkJson(
        pieces(text, size),
        (p) => p.length === 3 && p[1]?.array === true,
        (_, v) => void leaves.push(v),
      );
      expect(top).toEqual(value);
      expect(leaves).toEqual([7]);
    }
  });
  it("refuses a text cut short", async () => {
    for (const bad of ["", '{"a":{"b":1}', '{"a":"x', "[1,2}"])
      await expect(
        walkJson(
          pieces(bad, 4),
          () => false,
          () => undefined,
        ),
      ).rejects.toThrow(SyntaxError);
  });
});

const STREAM = "streamstreamstreamstream";
const M0 = Date.UTC(2025, 0, 10, 12, 0) / 1000;
const min = (ec: number, more: object = {}) => ({
  ec,
  cc: 1,
  sm: 2,
  sn: 1,
  sx: 9,
  tp: 20,
  pr: 76000,
  ...more,
});
const run = (from: number, n: number, ec: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [String(M0 + (from + i) * 60), min(ec)]));

const file = join(dir, "export.json");
writeFileSync(
  file,
  JSON.stringify({
    users: { u1: { email: "someone@example.org" } },
    profiles: {
      lab: {
        latest: { ts: 1 },
        ownerEmail: "someone@example.org",
        sessions: {
          // Uploaded: minutes 0-9, with minute 5 missing. Overlaps the live session below.
          "20250110_070000": {
            minutes: { ...run(0, 5, 50), ...run(6, 4, 50) },
            status: "completed",
          },
          [`session_${String((M0 + 3 * 60 - 20) * 1000)}`]: {
            // As the console exports it: minutes come before the fields they need.
            minutes: { ...run(3, 5, 90), [String(M0 + 480)]: min(-1), "99": min(1) },
            startTime: (M0 + 3 * 60 - 20) * 1000,
            status: "recording",
          },
        },
        visibility: "public",
      },
      other: { sessions: { s: { minutes: run(0, 2, 1) } } },
    },
  }),
);

async function stage(name: string, range: { from?: number; until?: number } = {}, type = "munra") {
  const store = await openLocalStore({ path: join(dir, `${name}.db`), driver: "node:sqlite" });
  open.push(() => store.close());
  const report = await stageV5({
    file,
    fileSha256: "a".repeat(64),
    profile: "lab",
    ...range,
    store,
    deviceType: v2.BUILTIN_DEVICE_TYPES.find((d) => d.id === type)!,
    streamId: STREAM,
    agentVersion: "test",
  });
  const minutes = store.minutesInRange(STREAM, 0, Number.MAX_SAFE_INTEGER);
  const sessions = store.listSessions(STREAM, 10);
  const hour = store.latestSummary(STREAM, M0 * 1000);
  const text = JSON.stringify([
    minutes,
    sessions,
    store.pendingItems("session-start", Date.now() + 1e9, 100),
  ]);
  return { report, minutes, sessions, hour, text };
}

describe("stageV5", () => {
  it("lists the profiles of an export", async () => {
    expect([...(await listV5Profiles(file))]).toEqual([
      ["lab", 16],
      ["other", 2],
    ]);
  });

  it("prefers live recordings, drops uploaded minutes next to a gap, and counts everything", async () => {
    const { report, minutes, sessions, hour, text } = await stage("whole");
    // Live 3-7. Of the uploaded, 0, 4, 6 and 9 touch a gap; 3 and 7 repeat; 1, 2 and 8 stay.
    expect(minutes.map((m) => [m.ts / 1000 - M0, m.record.n])).toEqual([
      [60, 50],
      [120, 50],
      [180, 90],
      [240, 90],
      [300, 90],
      [360, 90],
      [420, 90],
      [480, 50],
    ]);
    expect(report).toMatchObject({
      v5Minutes: 16,
      minutes: 8,
      discardedPartialMinutes: 4,
      repeatedDifferent: 2,
      repeatedSame: 0,
      liveSessions: 1,
      uploadedSessions: 1,
    });
    expect(Object.values(report.refused).reduce((a, b) => a + b)).toBe(2);
    // Nothing disappears without a reason.
    expect(8 + 4 + 2 + 2).toBe(report.v5Minutes);
    expect(hour?.entry).toMatchObject({ completeMinutes: 8, n: 600, liveSource: "nominal" });
    expect(hour?.entry.pressureHpa).toBeCloseTo(760);
    expect(sessions.map((s) => s.endReason).sort()).toEqual(["stop", "unknown"]);
    expect(text).toContain('\\"anchor\\":\\"unknown\\"');
    expect(text).not.toContain("example.org");
    // The queued documents never say that v5 counted what it did not.
    expect(text).not.toContain('\\"eventIdGaps\\"');
  });

  it("takes coincidences from live recordings only, and never says it checked the quality", async () => {
    const { minutes, report } = await stage("flag", {}, "cosmicwatch-v3x");
    expect(minutes.map((m) => m.record.coincidences)).toEqual(
      [50, 50, 90, 90, 90, 90, 90, 50].map((n) => (n === 90 ? 1 : undefined)),
    );
    expect(report.dropped).toEqual({ "coincidences of an uploaded file": 3 });
    expect(minutes.some((m) => "quality" in m.record)).toBe(false);
  });

  it("gives the same ids on a second run, and honours the range", async () => {
    const a = await stage("again");
    const b = await stage("again-2");
    expect(a.sessions.map((s) => s.id)).toEqual(b.sessions.map((s) => s.id));
    const cut = await stage("cut", { until: (M0 + 300) * 1000 });
    expect(cut.minutes.at(-1)?.ts).toBe((M0 + 240) * 1000);
    expect(cut.report.outsideRange).toBeGreaterThan(0);
  });
});

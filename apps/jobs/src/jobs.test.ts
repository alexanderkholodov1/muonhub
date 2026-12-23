import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { parseArgs } from "./cli.js";
import { dayFindings, mirrorFindings, yesterday } from "./integrity.js";
import { runIntegrity, runSilence, runUsage } from "./jobs.js";
import { silenceDeliveries } from "./silence.js";
import type { JobsStore } from "./store.js";
import { METRICS, figureOf, monitoringQuery, pacificMidnight } from "./usage.js";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const stream = (id: string, extra: Partial<v2.Stream> = {}): v2.Stream => ({
  schemaVersion: 2,
  id: `${id}000000000000000000000`.slice(0, 20),
  ownerUid: "ownerA",
  stationId: "station0000000000000",
  deviceId: "dev1",
  status: "active",
  createdAt: NOW - 86_400_000,
  ...extra,
});

function fakeStore(init: {
  streams: v2.Stream[];
  lastMinute?: Record<string, number>;
  minutes?: Record<string, { ts: number; n: number }[]>;
  summaries?: Record<string, v2.DaySummary>;
  mirrors?: { streamId: string; history: boolean }[];
}): JobsStore & { sent: [string, v2.Notification][]; readings: v2.UsageReading[] } {
  const ledger = new Set<string>();
  const sent: [string, v2.Notification][] = [];
  const readings: v2.UsageReading[] = [];
  return {
    sent,
    readings,
    streams: async () => init.streams,
    lastMinute: async (id) => init.lastMinute?.[id],
    admins: async () => ["adminX"],
    notify: async (uid, n) => {
      if (ledger.has(`${uid}-${n.id}`)) return false;
      ledger.add(`${uid}-${n.id}`);
      sent.push([uid, n]);
      return true;
    },
    dayMinutes: async (id) => init.minutes?.[id] ?? [],
    daySummary: async (id) => init.summaries?.[id] ?? null,
    mirrors: async () => init.mirrors ?? [],
    addUsageReading: async (r) => void readings.push(r),
    deletedStations: async () => [],
    purgeStation: async () => false,
    trashedPieces: async () => [],
    purgePiece: async () => undefined,
    recountStorage: async () => [],
    repairAccess: async () => [],
    orphanAccess: async () => [],
    adminMismatch: async () => 0,
    stationOwners: async () => OWNERS,
  };
}
const OWNERS = new Map([["station0000000000000", "newOwner"]]);
const quiet = { now: NOW, log: () => undefined };

describe("silence job", () => {
  const live = stream("live");
  const fresh = stream("fresh");
  const old = stream("hist", { origin: "import" });
  const stopped = stream("stop", { status: "stopped" });
  const lastMinute = new Map<string, number | undefined>([
    [live.id, NOW - 20 * 60_000],
    [fresh.id, NOW - 2 * 60_000],
    [old.id, NOW - 86_400_000],
    [stopped.id, NOW - 86_400_000],
  ]);

  it("tells who owns the station now of a live stream whose newest minute is older than the threshold", () => {
    const d = silenceDeliveries({
      streams: [live, fresh, old, stopped, { ...live, stationId: "deleted" }],
      owners: OWNERS,
      lastMinute,
      now: NOW,
    });
    expect(d.map((x) => [x.uid, x.notification.id])).toEqual([
      ["newOwner", `silence-${live.id}-${String(NOW - 20 * 60_000)}`],
    ]);
  });
  it("never tells one silence twice, even after the notification was deleted", async () => {
    const store = fakeStore({
      streams: [live],
      lastMinute: Object.fromEntries(lastMinute) as Record<string, number>,
    });
    expect(await runSilence(store, { ...quiet, apply: false })).toBe(0);
    expect(store.sent).toHaveLength(0);
    expect(await runSilence(store, { ...quiet, apply: true })).toBe(1);
    expect(await runSilence(store, { ...quiet, apply: true })).toBe(0);
  });
});

describe("integrity job", () => {
  const H = Date.UTC(2026, 11, 19, 3);
  const summary = (completeMinutes: number, n: number): v2.DaySummary =>
    ({
      schemaVersion: 2,
      streamId: "s",
      day: "2026-12-19",
      hours: { "03": { hourStart: H, completeMinutes, n, liveSource: "nominal" } },
      updatedAt: H,
    }) as v2.DaySummary;
  const minutes = [
    { ts: H, n: 10 },
    { ts: H + 60_000, n: 12 },
  ];

  it("agrees when the summary matches the minutes", () => {
    expect(dayFindings("s", minutes, summary(2, 22))).toEqual([]);
  });
  it("reports differing counts, hours without minutes and minutes without a summary", () => {
    expect(dayFindings("s", minutes, summary(2, 21))[0]?.what).toContain(
      "21 events, stored 2 / 22",
    );
    expect(dayFindings("s", [], summary(2, 22))[0]?.what).toContain("no minute");
    expect(dayFindings("s", minutes, null)[0]?.what).toContain("no summary");
  });
  it("reports a history mirror whose stream is not labelled imported", () => {
    const s = stream("x");
    const i = stream("y", { origin: "import" });
    const m = new Map([
      [s.id, s],
      [i.id, i],
    ]);
    expect(
      mirrorFindings(
        [
          { streamId: s.id, history: true },
          { streamId: i.id, history: true },
          { streamId: "zzz", history: false },
        ],
        m,
      ).map((f) => f.streamId),
    ).toEqual([s.id]);
  });
  it("checks yesterday (UTC) and tells each admin once per day", async () => {
    expect(yesterday(NOW)).toEqual({
      day: "2026-12-19",
      from: Date.UTC(2026, 11, 19),
      to: Date.UTC(2026, 11, 20),
    });
    const s = stream("s");
    const store = fakeStore({ streams: [s], minutes: { [s.id]: minutes } });
    expect(await runIntegrity(store, { ...quiet, apply: true })).toHaveLength(1);
    await runIntegrity(store, { ...quiet, apply: true });
    expect(store.sent.map(([uid, n]) => [uid, n.id])).toEqual([["adminX", "integrity-2026-12-19"]]);
  });
});

describe("usage job", () => {
  it("asks Monitoring for one reduced bucket over the limit's window", () => {
    const q = monitoringQuery(
      METRICS.find((m) => m.resource === "firestoreReadsDay")!,
      NOW,
    );
    expect(q.get("aggregation.crossSeriesReducer")).toBe("REDUCE_SUM");
    expect(q.get("aggregation.perSeriesAligner")).toBe("ALIGN_SUM");
    expect(q.get("interval.startTime")).toBe(new Date(pacificMidnight(NOW)).toISOString());
    // 12:00 UTC on 20 Dec is 04:00 in Los Angeles (PST, UTC-8).
    expect(pacificMidnight(NOW)).toBe(Date.UTC(2026, 11, 20, 8));
    expect(q.get("aggregation.alignmentPeriod")).toBe(`${String(4 * 3600)}s`);
  });
  it("reads int64 and double points, and nothing as null", () => {
    expect(figureOf({ timeSeries: [{ points: [{ value: { int64Value: "42" } }] }] })).toBe(42);
    expect(figureOf({ timeSeries: [{ points: [{ value: { doubleValue: 1.5 } }] }] })).toBe(1.5);
    expect(figureOf({})).toBeNull();
  });
  it("leaves a metric without data out of the reading (never 0) and names it", async () => {
    const store = fakeStore({ streams: [] });
    const reading = await runUsage(
      store,
      async (p) =>
        p.get("filter")!.includes("read_ops")
          ? { timeSeries: [{ points: [{ value: { int64Value: "1234" } }] }] }
          : {},
      { ...quiet, apply: true },
    );
    expect(reading?.values).toEqual({ firestoreReadsDay: 1234 });
    expect(reading?.note).toContain("rtdbStorageBytes");
    expect(reading?.recordedBy).toBe("jobs");
    expect(store.readings).toHaveLength(1);
  });
});

describe("cli", () => {
  it("parses a job and --apply, and refuses anything else", () => {
    expect(parseArgs(["usage"])).toEqual({ job: "usage", apply: false });
    expect(parseArgs(["silence", "--apply"])).toEqual({ job: "silence", apply: true });
    expect(() => parseArgs(["repair"])).toThrow(/usage/);
    expect(() => parseArgs(["usage", "--force"])).toThrow(/unknown/);
  });
});

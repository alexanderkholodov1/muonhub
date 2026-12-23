/** What left the screens last: the records they store and the figures they show (spec 0116). */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { RESOURCE_IDS, limitOf } from "@muonhub/operations";
import { describe, expect, it } from "vitest";
import { readingFrom } from "./admin/usage.js";
import { dayStart, daysRange, importedDays } from "./dashboard/days.js";
import { compareExternal } from "./external/compute.js";
import { findTogether, learnStreamRate } from "./lab/rates.js";
import {
  accidentalPercent,
  analyseHours,
  readMuographyDays,
  simulateBoth,
} from "./muography/compute.js";
import { readSpace, spaceLevel } from "./recordings/space.js";
import { assemblyRecord, assemblyRows, expectationOf, measureSingles } from "./science/assembly.js";
import { newCalibration, proposeCalibration } from "./science/calibration-helpers.js";
import {
  addEvent,
  analyzeCoincidences,
  coincidenceCard,
  parseWindows,
  type Channel,
} from "./science/coincidences.js";
import { comparisonFigures, compareStreams } from "./science/compute.js";
import { RAW_VIEW, type StreamOption } from "./science/data.js";
import { qualityOf, spectrumOf } from "./science/spectrum.js";
import { derivedRecord, saveRecipeView } from "./science/views.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2027, 0, 10, 12, 30);
const TOP = Date.UTC(2027, 0, 10, 12);

const page = <T>(items: T[]) => Promise.resolve({ items, nextCursor: null });
const provider = (p: object): dp.DataProviderV2 => p as unknown as dp.DataProviderV2;
const device = (id: string): v2.Device =>
  ({
    id,
    label: id,
    deviceType: { id: "x", version: 1 },
    geometry: { activeAreaCm2: 25 },
  }) as unknown as v2.Device;
const option = (streamId: string, stationId: string): StreamOption => ({
  streamId,
  stationId,
  label: streamId,
  stationName: stationId,
  device: null,
});
const minutes = (from: number, to: number, n: (i: number) => number) => {
  const out: { ts: number; n: number; liveMs: number }[] = [];
  for (let ts = from; ts < to; ts += MINUTE)
    out.push({ ts, n: n((ts - from) / MINUTE), liveMs: 30_000 });
  return out;
};
const reads =
  (n: (id: string, i: number) => number) =>
  (id: string, r: { fromTs: number; toTs: number }): Promise<unknown> =>
    page(minutes(r.fromTs, r.toTs, (i) => n(id, i)));

describe("views", () => {
  it("stores a recipe and its view as their next versions, under the same id", async () => {
    const made: unknown[] = [];
    const add = (x: unknown): Promise<void> => (made.push(x), Promise.resolve());
    const id = await saveRecipeView(
      provider({
        addRecipe: add,
        addView: add,
        listViews: () => page([{ id: "my-view", version: 4 }]),
      }),
      {
        stream: { streamId: "s", stationId: "st" },
        draft: {
          name: " My view! ",
          deadTime: true,
          pressure: "off",
          beta: 0,
          p0: 0,
          calibration: false,
          threshold: "off",
          thresholdValue: 0,
          binMinutes: 10,
        },
        unit: undefined,
        recipes: [{ id: "my-view", version: 2 } as v2.Recipe],
        authorUid: "u",
        now: NOW,
      },
    );
    expect(id).toBe("my-view");
    expect(made).toMatchObject([
      { id, version: 3, stationId: "st", authorUid: "u", createdAt: NOW },
      { id, version: 5, streamId: "s", recipe: { id, version: 3 } },
    ]);
  });

  it("keeps where a derived series came from", () => {
    const r = derivedRecord({
      streamId: "s",
      view: { id: "v", version: 2, name: "v", steps: [] },
      input: { fromTs: 1, toTs: 2, minutes: [] },
      result: {
        quantity: "rate",
        unit: "s⁻¹",
        binMs: MINUTE,
        points: [{ start: 1, value: 2, sigma: 3, uncorrected: true }],
        applied: [],
        notApplied: [],
        excludedCells: 0,
      } as unknown as Parameters<typeof derivedRecord>[0]["result"],
      label: " name ",
      requestedBy: "u",
      now: NOW,
      build: "abc",
    });
    expect(r).toMatchObject({
      label: "name",
      derived: true,
      source: { viewId: "v", viewVersion: 2, fromTs: 1, toTs: 2, build: "abc" },
      ts: [1],
      value: [2],
      sigma: [3],
      uncorrected: [true],
    });
  });
});

describe("spectrum, quality and calibration", () => {
  const edges = Array.from({ length: 41 }, (_, i) => i * 5);
  const shape = edges
    .slice(0, -1)
    .map((e) => Math.round(4000 * Math.exp(-(((e + 2.5 - 60) / 15) ** 2) / 2)));
  const hour = (i: number, own: Partial<v2.HourEntry> = {}): v2.HourEntry =>
    ({
      hourStart: TOP - (i + 1) * HOUR,
      completeMinutes: 60,
      n: 6000,
      pressureHpa: 720 + (i % 7),
      temperatureC: 20,
      histogram: shape,
      ...own,
    }) as v2.HourEntry;

  it("scales the fit to the highest bin, and has no spectrum without bins", () => {
    const s = spectrumOf([hour(0)], { edges, unit: "mV" });
    expect(s.centers[0]).toEqual({ x: 2.5, y: shape[0] });
    expect(s.fit?.status).toBe("ok");
    const top = Math.max(...s.fitCurve.map((p) => p.y));
    expect(top / Math.max(...shape)).toBeGreaterThan(0.9);
    expect(top / Math.max(...shape)).toBeLessThanOrEqual(1);
    expect(spectrumOf([hour(0)], undefined).histogram).toBeUndefined();
    expect(spectrumOf([], { edges, unit: "adc" })).toMatchObject({ unit: "adc", centers: [] });
  });

  it("gives the coverage and the hours of a range", () => {
    const q = qualityOf({
      minutes: minutes(TOP - 2 * HOUR, TOP - HOUR, () => 60),
      fromTs: TOP - 2 * HOUR,
      toTs: TOP,
    });
    expect(q.stats.coverage).toBeCloseTo(0.5);
    expect(q.bins).toHaveLength(1);
  });

  it("proposes from the stream with most hours, never from two together", async () => {
    const hoursOf: Record<string, v2.HourEntry[]> = {
      a: [hour(0)],
      b: Array.from({ length: 5 }, (_, i) => hour(i)),
    };
    const found = await proposeCalibration(
      provider({
        listDaySummaries: (id: string) => page([{ hours: { ...hoursOf[id] } }]),
        getDeviceType: () => Promise.resolve({ defaults: { histogramEdges: edges } }),
      }),
      device("d"),
      ["a", "b"],
      { fromTs: TOP - DAY, toTs: TOP },
    );
    expect(found).toMatchObject({ hours: 5, streamsWithHours: 2 });
    expect(found.proposals).toHaveLength(3);
    expect(
      newCalibration({
        deviceId: "d",
        previous: [{ version: 3 } as v2.Calibration],
        validFrom: 1,
        parameters: {},
        note: " ",
        authorUid: "u",
        now: NOW,
      }),
    ).toEqual({
      schemaVersion: 2,
      deviceId: "d",
      version: 4,
      validFrom: 1,
      parameters: {},
      authorUid: "u",
      createdAt: NOW,
    });
  });
});

describe("assembly", () => {
  it("places the stored plates, keeps the others apart, and stores only the included", () => {
    const stored = {
      members: [{ deviceId: "b", position: { x: 1, y: 2, z: 3 }, tiltDeg: 4 }],
    } as unknown as v2.Assembly;
    const rows = assemblyRows([device("a"), device("b"), device("c")], stored);
    expect(rows.map((r) => [r.include, r.z])).toEqual([
      [false, -0],
      [true, 3],
      [false, -20],
    ]);
    expect(assemblyRecord("st", rows, NOW)).toEqual({
      schemaVersion: 2,
      stationId: "st",
      members: stored.members,
      updatedAt: NOW,
    });
  });

  it("measures a device alone per second of live time, and leaves out one without stream", async () => {
    const streams = [{ id: "s", deviceId: "a" }] as v2.Stream[];
    const p = provider({ readMinutes: reads(() => 60) });
    expect(await measureSingles(p, ["a", "b"], streams, NOW)).toEqual({ a: 2 });
  });

  it("has no expectation while two plates overlap", () => {
    const plate = { x: 0, y: 0, z: 0, widthCm: 5, lengthCm: 5, tiltDeg: 0 };
    expect(expectationOf(plate, plate, 1, 1, 0.01)).toBeNull();
    expect(expectationOf(plate, { ...plate, z: -10 }, 1, 1, 0.01)).not.toBeNull();
  });
});

describe("coincidences", () => {
  const channel = (id: string, role: Channel["role"], times: number[]): Channel => ({
    id,
    label: id,
    times,
    offsetMs: 0,
    role,
  });

  it("reads windows and adds each event once, in order", () => {
    expect(parseWindows("1, 2;x -3  4")).toEqual([1, 2, 4]);
    const one = addEvent([channel("a", "require", [5])], "a", 2);
    expect(one[0]?.times).toEqual([2, 5]);
    expect(addEvent(one, "a", 5)[0]?.times).toEqual([2, 5]);
  });

  it("uses each channel by its role and says so in the card", () => {
    const times = Array.from({ length: 50 }, (_, i) => i * 1000);
    const channels = [
      channel("a", "require", times),
      channel("b", "anyOf", times),
      channel("c", "veto", [10]),
      channel("d", "ignore", times),
    ];
    const options = { windows: [2, 4], resolutionMs: 1, anyMin: 3, maxLagMs: 100 };
    const result = analyzeCoincidences(channels, options);
    expect(result.pattern).toEqual({
      require: ["a"],
      anyOf: { channels: ["b"], min: 1 },
      veto: ["c"],
    });
    expect(result.delays).toHaveLength(2);
    const card = coincidenceCard({
      channels,
      source: "file",
      result,
      resolutionMs: 1,
      maxLagMs: 100,
      now: NOW,
    });
    expect(card.inputs[0]).toMatchObject({ viewId: "local-file", fromTs: 0, toTs: 49_000 });
  });
});

describe("comparisons", () => {
  it("reads the last hours of each stream through its view", async () => {
    const asked: number[][] = [];
    const p = provider({
      readMinutes: (id: string, r: { fromTs: number; toTs: number }) => {
        asked.push([r.fromTs, r.toTs]);
        return reads((s, i) => (s === "a" ? 100 : 50) + (i % 60))(id, r);
      },
    });
    const { result, labels } = await compareStreams(
      p,
      [
        { stream: option("a", "x"), view: undefined },
        { stream: option("b", "y"), view: RAW_VIEW },
      ],
      {
        hours: 24,
        now: NOW,
        binMinutes: 10,
        normalization: "rate",
        liveTime: true,
        offsetMinutes: 0,
      },
    );
    expect(labels).toEqual(["a · Raw", "b · Raw"]);
    expect(asked).toEqual([
      [TOP - DAY, TOP],
      [TOP - DAY, TOP],
    ]);
    expect(comparisonFigures(result)).toMatchObject({ bins: 144, absentBins: 0 });
  });

  it("puts a stream beside an external series only with enough common times", () => {
    const series = {
      source: "nmdb",
      key: "K",
      points: Array.from({ length: 24 }, (_, i) => ({
        t: TOP - (24 - i) * HOUR,
        v: 100 + (i % 5),
      })),
    } as unknown as Parameters<typeof compareExternal>[0]["selected"];
    const range = { fromTs: TOP - DAY, toTs: TOP, binMs: HOUR };
    const data = minutes(TOP - DAY, TOP, (i) => 100 + (Math.floor(i / 60) % 5));
    const both = compareExternal({ minutes: data, selected: series, ...range });
    expect(both.paired.x).toHaveLength(24);
    expect(both.corr?.r).toBeGreaterThan(0.99);
    expect(both.nominal).toBe(false);
    const none = compareExternal({ minutes: null, selected: undefined, ...range });
    expect(none).toMatchObject({ rate: [], ext: [], corr: null, lags: null, nominal: false });
  });

  it("counts two streams of a station as one place, and says when hours are few", async () => {
    const p = provider({ listDaySummaries: () => page([]) });
    const streams = [option("a", "x"), option("b", "x"), option("c", "y")];
    expect((await findTogether(p, streams, NOW)).status).toBe("not-computable");
    expect((await learnStreamRate(p, "a", NOW)).status).toBe("not-computable");
  });
});

describe("space", () => {
  it("warns before the next piece does not fit", () => {
    expect(spaceLevel(99_500_000, 100_000_000, null)).toBe("full");
    expect(spaceLevel(81_000_000, 100_000_000, null)).toBe("near");
    expect(spaceLevel(1, 100_000_000, 3)).toBe("near");
    expect(spaceLevel(1, 100_000_000, 30)).toBeNull();
  });

  it("gives the days left at the pace of the last week", async () => {
    const of = (items: unknown[]) =>
      provider({
        getStorageOverview: () =>
          Promise.resolve({ bytes: 10, limitBytes: 110, stations: [{ stationId: "x" }] }),
        listStreams: () => page([{ id: "s" }]),
        listRawPieces: () => page(items),
      });
    expect((await readSpace(of([{ fromTs: NOW - 2 * DAY, bytes: 20 }]), NOW)).days).toBe(10);
    expect((await readSpace(of([]), NOW)).days).toBeNull();
  });
});

describe("days", () => {
  it("includes the last day, never the future, and refuses what is not in order", () => {
    const start = dayStart("2027-01-05") as number;
    expect(daysRange("2027-01-05", "2027-01-05", NOW)).toEqual({
      fromTs: start,
      toTs: start + DAY,
    });
    expect(daysRange("2027-01-05", "2027-02-01", NOW)?.toTs).toBe(NOW);
    expect(daysRange("2027-01-06", "2027-01-04", NOW)).toBeNull();
    expect(daysRange("", "2027-01-04", NOW)).toBeNull();
  });

  it("shows the first week of an imported recording", () => {
    const from = dayStart("2025-03-01") as number;
    const sessions = [{ startedAt: from, endedAt: from + 30 * DAY }] as v2.Session[];
    expect(importedDays({ stream: { origin: "import" } as v2.Stream, sessions })).toEqual({
      from: "2025-03-01",
      to: "2025-03-07",
    });
    expect(importedDays({ stream: {} as v2.Stream, sessions })).toBeNull();
  });
});

describe("muography", () => {
  it("simulates both exposures within its limits", () => {
    const s = simulateBoth({ seed: 1, skyHours: 0, targetHours: 0, opacity: -5 });
    expect(s.synthetic).toBe(true);
    expect(s.sky.liveS / 3600).toBeCloseTo(0.25, 1);
    expect(accidentalPercent({ ...s.sky, accidentalTracks: null })).toBeNull();
    expect(accidentalPercent({ ...s.sky, counts: [150, 50], accidentalTracks: 10 })).toBe(5);
  });

  it("reads whole days in pages, and does not analyse without open sky", async () => {
    const asked: (string | null)[] = [];
    const p = provider({
      listMuographyHours: (_: string, from: number, to: number, o: { cursor: string | null }) => {
        asked.push(o.cursor);
        expect(to - from).toBe(2 * DAY);
        return Promise.resolve({ items: [{}], nextCursor: o.cursor === null ? "next" : null });
      },
    });
    expect(await readMuographyDays(p, "s", "2027-01-05", "2027-01-06")).toHaveLength(2);
    expect(asked).toEqual([null, "next"]);
    expect(await readMuographyDays(p, "s", "2027-01-06", "2027-01-05")).toEqual([]);
    expect(analyseHours([], [])).toEqual({ problem: "no-hours" });
  });
});

describe("usage readings", () => {
  it("stores what was typed, or says which figure cannot be read", () => {
    const of = (fields: Record<string, string>) =>
      readingFrom({ field: (n) => fields[n] ?? "", recordedBy: "u", now: NOW });
    const id = RESOURCE_IDS.find(
      (r) => limitOf(r).unit === "bytes",
    ) as (typeof RESOURCE_IDS)[number];
    const known = of({ [id]: "1.2 GB", note: " n " });
    if ("problem" in known) throw new Error(known.problem);
    expect(known).toMatchObject({ takenAt: NOW, values: { [id]: 1.2e9 }, note: "n" });
    expect(of({ [id]: "many" })).toEqual({ problem: "bad-figure", resource: id });
    expect(of({})).toEqual({ problem: "empty" });
  });
});

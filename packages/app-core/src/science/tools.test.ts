import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { ParameterCard } from "@muonhub/physics";
import type { v2 } from "@muonhub/shared";
import { rowsOf } from "../catalogue/columns.js";
import { DEFAULT_VIEW, readView } from "../dashboard/chart-view.js";
import { hourlyRates, learnHours } from "../lab/rates.js";
import { bridgeFeature } from "../network/bridge.js";
import { downloadPieces, formatSize, sizeOf } from "../recordings/pieces.js";
import { detectFormat } from "@muonhub/byod";
import { plateOf } from "./assembly.js";
import { hourlyPoints, toStored } from "./calibration-helpers.js";
import { cardSummaryLines } from "./card.js";
import { demoChannels, parseEventFile } from "./coincidence-sources.js";
import { draftToSteps } from "./recipe-draft.js";

const hour = (over: Partial<v2.HourEntry> = {}): v2.HourEntry => ({
  hourStart: 0,
  completeMinutes: 60,
  n: 900,
  liveSource: "nominal",
  ...over,
});

describe("hours as rates", () => {
  it("uses the live time, nominal when not measured, and leaves thin hours out", () => {
    const hours = [hour(), hour({ hourStart: 1, liveMs: 1_800_000 }), hour({ completeMinutes: 9 })];
    expect(hourlyRates(hours)).toEqual([
      { hourStart: 0, rate: 0.25, sigma: 30 / 3600 },
      { hourStart: 1, rate: 0.5, sigma: 30 / 1800 },
    ]);
    expect(hourlyPoints(hours).map((p) => p.liveMs)).toEqual([3_600_000, 1_800_000, 540_000]);
  });

  it("learns only from hours with pressure and temperature", () => {
    expect(learnHours([hour({ pressureHpa: 720 })])).toEqual([]);
    expect(learnHours([hour({ pressureHpa: 720, temperatureC: 20 })])).toHaveLength(1);
  });
});

describe("events for coincidences", () => {
  const MUNRA = [
    "270  111753  60  1881  0.9  76501.6  27.1  46100  0  COSMIC",
    "271  111900  60  1881  0.9  76501.6  27.1  100  0  COSMIC",
  ];
  const HEADER =
    "Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C] DeadTime[us] Coincident COSMIC";

  it.each<[string, string, number[]]>([
    ["one column", "10\n20\n", [10, 20]],
    ["MuNRa", MUNRA.join("\n"), [111753, 111900]],
    ["MuNRa with its header", [HEADER, ...MUNRA].join("\n"), [111753, 111900]],
    ["MuNRa glued", MUNRA.join(""), [111753, 111900]],
    [
      "MuNRa with a line cut short",
      [MUNRA[0], "271  111900  60  18", MUNRA[1]].join("\n"),
      [111753, 111900],
    ],
    ["v3X", "Event Timestamp[s] Flag ADC[12b] SiPM[mV] Deadtime[s]\n1 2.5 0 9 1 0.1\n", [2500]],
    [
      "a header after #",
      "#Event\tTimestamp[s]\tFlag\n1\t0.5\t0\n2\t1.5\t0\n4\t3.5\t0\n",
      [500, 1500, 3500],
    ],
    ["a quoted header", '"Time[s]","mV"\n1.5,3\n', [1500]],
    ["an index column", ",time_s,mV\n0,1.5,3\n1,2.5,3\n", [1500, 2500]],
    ["an index column, with tabs", "\ttime_s\tmV\n0\t1.5\t3\n1\t2.5\t3\n", [1500, 2500]],
    ["seconds in words", "Time (sec),mV\n1.5,3\n", [1500]],
    ["nanoseconds", "Time[ns],mV\n5000000,3\n", [5]],
    ["microseconds joined", "timeUs,mV\n3000,3\n", [3]],
    ["a unit after a space", "Event Time (us) ADC\n1 3000 7\n", [3]],
    ["decimal commas", "time[s];mV\n1,234;5\n1,900;6\n", [1234, 1900]],
    ["decimal commas, one column", "time[s]\n1,234\n", [1234]],
    [
      "a note with a number before the lines",
      ["# Acquisition time (s): 3600", ...MUNRA].join("\n"),
      [111753, 111900],
    ],
    ["a comment that is a number", "# 5\n10\n20\n", [10, 20]],
    [
      "a recording that starts in the middle of a line",
      ["60  1881  0.9  76501.6  27.1  46100  0  COSMIC", ...MUNRA].join("\n"),
      [111753, 111900],
    ],
    [
      "v3X with its three axes",
      "Event Timestamp[s] Accel(XYZ) Gyro(XYZ)\n1 2.5 1 2 3 4 5 6\n",
      [2500],
    ],
    ["lines that end in a separator", "Event,Time[ms],\n1,30,\n", [30]],
    ["dead time before the time", "Event\tDeadTime (us)\tTime (us)\n1\t7\t3000\n", [3]],
  ])("reads the time of %s", (_, text, times) => {
    expect(parseEventFile(text)).toMatchObject({ times, clock: "own" });
    expect(parseEventFile(text).problem).toBeUndefined();
  });

  it.each<[string, string, string]>([
    ["numbered events", "1 0.5 0\n2 1.5 0\n4 3.5 0\n", "column"],
    ["a header without a time", "Event,mV\n1,5\n2,9\n4,9\n", "column"],
    ["the v5 order without a header", "1,20,14,76000,3,0,1500\n1,20,14,76000,3,0,1600\n", "column"],
    ["a time without a unit", "time,adc\n1760000000.123,5\n", "unit"],
    ["an unknown unit", "time[min],adc\n3,5\n", "unit"],
    ["a note taken for a header", "Run time (s),3600\nid,ms\n1,10\n2,30\n", "column"],
    ["decimal commas between commas", "time[s],mV\n1,234,5\n1,900,6\n", "empty"],
    ["the plural of time", "times,adc\n100,5\n", "unit"],
    ["two times", "time_s,time_us,adc\n10,500000,3\n", "column"],
    ["a rise time and a time", "Event,RiseTime[ns],Timestamp[ms]\n1,5,30\n", "column"],
    ["one column of another unit", "seconds\n1.5\n2.5\n", "unit"],
    ["one column that is no time", "mV\n5\n9\n", "unit"],
    ["seconds since 1970", "1760000000.123\n1760000001.456\n", "unit"],
    [
      "an hour that repeats",
      "2026-11-01 01:59:00.000\t1 2 3\n2026-11-01 01:00:01.000\t2 3 4\n",
      "restart",
    ],
    ["microseconds since 1970", "1760000000123000\n", "unit"],
    ["a restarted detector", "500\n90000\n700\n800\n", "restart"],
    [
      "a header with columns the lines lack",
      "Comp_date Comp_time Event Ardn_time[ms] ADC SiPM[mV] Deadtime[ms] Temp[C]\n1 2345 60 10.5 5 23\n",
      "empty",
    ],
    ["no data", "### CosmicWatch\n", "empty"],
  ])("refuses %s", (_, text, problem) => {
    expect(parseEventFile(text)).toMatchObject({ problem, times: [] });
  });

  it("takes the computer's time from a recording of the agent or of the v5 bridge", () => {
    const at = Date.UTC(2026, 11, 7, 10, 0, 0, 250);
    const agent = `2026-12-07T10:00:00.000Z\t${HEADER}\n2026-12-07T10:00:00.250Z\t${MUNRA[0] ?? ""}\n`;
    expect(parseEventFile(agent)).toEqual({ times: [at], skipped: 1, clock: "utc" });
    expect(
      parseEventFile(`# MuNRa Detector Data\n2026-12-07 10:00:00.250\t${MUNRA[0] ?? ""}\n`),
    ).toEqual({ times: [at], skipped: 1, clock: "local" });
    // A downloaded recording: the time twice, then the line; the detector's header is no event.
    const row = (ms: number, line: string) =>
      `${new Date(ms).toISOString()}\t${String(ms)}\t${line}\n`;
    expect(
      parseEventFile(`# time_utc\ttime_ms\tline\n${row(at - 9, HEADER)}${row(at, MUNRA[0] ?? "")}`),
    ).toEqual({ times: [at], skipped: 2, clock: "utc" });
    expect(parseEventFile(`${String(at)},3\n`)).toEqual({ times: [at], skipped: 0, clock: "utc" });
  });

  it("makes the same synthetic pair from the same seed", () => {
    const pair = demoChannels(0.1, 3);
    expect(pair).toHaveLength(2);
    expect(pair).toEqual(demoChannels(0.1, 3));
  });
});

describe("a recipe form", () => {
  const draft = {
    name: "x",
    deadTime: true,
    pressure: "off",
    beta: -0.12,
    p0: 720,
    calibration: false,
    threshold: "off",
    thresholdValue: 30,
    binMinutes: 60,
  } as const;
  it("writes only the steps that were asked, always ending in the bin", () => {
    expect(draftToSteps(draft)).toEqual([
      { kind: "deadTime", enabled: true },
      { kind: "bin", minutes: 60 },
    ]);
    expect(
      draftToSteps({ ...draft, calibration: true, threshold: "value", pressure: "fixed" }, "adc"),
    ).toEqual([
      { kind: "calibration", mode: "valid-at-time" },
      { kind: "amplitudeThreshold", source: "value", value: 30, unit: "adc" },
      { kind: "deadTime", enabled: true },
      { kind: "pressure", enabled: true, source: "fixed", betaPercentPerHpa: -0.12, p0Hpa: 720 },
      { kind: "bin", minutes: 60 },
    ]);
    const steps = draftToSteps({ ...draft, threshold: "calibration", pressure: "calibration" });
    expect(steps.map((s) => ("source" in s ? s.source : s.kind))).toEqual([
      "calibration",
      "deadTime",
      "calibration",
      "bin",
    ]);
  });
});

describe("small readings", () => {
  it("a kept chart view, or the default when it is absent, broken or not ours", () => {
    const view = { hidden: ["live"], kind: "bars", stacked: true };
    expect(readView(JSON.stringify(view))).toEqual(view);
    for (const bad of [null, "{", '{"kind":"pie"}']) expect(readView(bad)).toEqual(DEFAULT_VIEW);
  });

  it("every column of a sample has a row, in the order of the columns", () => {
    const line = "270 111753 60 1881 0.9 76501.6 27.1 46100 0 COSMIC";
    const d = detectFormat(Array.from({ length: 5 }, () => line));
    const rows = rowsOf(d);
    expect(rows).toHaveLength(d.columns.length);
    expect(rows.map((r) => r.field.source)).toEqual(d.columns.map((c) => c.source));
  });

  it("a plate is a square of the device's active area", () => {
    const device = { geometry: { activeAreaCm2: 25 } } as v2.Device;
    expect(plateOf(device, { x: 0, y: 1, z: 2, tiltDeg: 3 })).toMatchObject({
      widthCm: 5,
      lengthCm: 5,
      tiltDeg: 3,
    });
  });

  it("a parameter card in lines: code, inputs, parameters", () => {
    const card = {
      kind: "comparison",
      createdAt: 0,
      code: { physicsVersion: "2.0.0", build: "b1" },
      inputs: [{ streamId: "s", viewId: "raw", viewVersion: 2, fromTs: 0, toTs: 60_000 }],
      parameters: { a: 1 },
    } as unknown as ParameterCard;
    expect(cardSummaryLines(card)).toEqual([
      "MuonHub comparison · physics 2.0.0 · build b1 · 1970-01-01T00:00:00.000Z",
      "s · view raw v2 · 1970-01-01T00:00:00.000Z → 1970-01-01T00:01:00.000Z",
      'parameters: {"a":1}',
    ]);
  });

  it("copies stored parameters, and never shows the lab's exact place", () => {
    const stored = { beta: { value: 1 } } as unknown as Record<string, v2.CalibrationParameter>;
    expect(toStored(stored)).toEqual(stored);
    expect(bridgeFeature(true).properties).toMatchObject({ approximate: true, active: true });
  });
});

describe("complete recordings", () => {
  it("writes sizes with their unit and adds the pieces up", () => {
    expect([999, 1500, 2_500_000, 25_000_000].map(formatSize)).toEqual([
      "999 B",
      "2 kB",
      "2.5 MB",
      "25 MB",
    ]);
    expect(sizeOf([{ bytes: 2 }, { bytes: 3 }] as v2.RawPiece[])).toBe(5);
  });

  it("joins the pieces in one file, reporting each", async () => {
    const seen: number[] = [];
    const blob = await downloadPieces(
      { getRawPieceData: async () => new Uint8Array(gzipSync("5\tabc\n")) },
      "s",
      [
        { id: "a", fromTs: 0 },
        { id: "b", fromTs: 60_000 },
      ] as v2.RawPiece[],
      (n) => void seen.push(n),
    );
    const lines = (await blob.text()).trimEnd().split("\n");
    expect(lines[0]).toBe("# time_utc\ttime_ms\tline");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("\tabc");
    expect(seen).toEqual([1, 2]);
  });
});

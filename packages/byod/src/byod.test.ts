import { describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import {
  allowedTransitions,
  buildDraft,
  builtinDeviceType,
  createParser,
  detectFormat,
  openReports,
  proposeMappings,
  validateAgainstSample,
  type Detection,
} from "./index.js";

// Real MuNRa lines from the laboratory detector (capture of 2026-12-07) with its header.
const MUNRA_SAMPLE = [
  "Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C]",
  "4863297\t1996016712\t91\t2499\t1.3\t76497.9\t29.8\t44021\t0\tCOSMIC",
  "4863298\t1996016869\t64\t306\t0.4\t76497.9\t29.8\t6044\t0\tCOSMIC",
  "4863299\t1996017165\t73\t1978\t1.0\t76493.6\t29.9\t43938\t0\tCOSMIC",
  "4863301\t1996018682\t73\t2107\t1.1\t76516.0\t29.9\t81812\t0\tCOSMIC",
  "4863302\t1996018820\t67\t201\t0.3\t76516.0\t29.9\t6078\t0\tCOSMIC",
];

// CosmicWatch v3X lines (format of the built-in type), no header.
const V3X_SAMPLE = Array.from(
  { length: 30 },
  (_, i) =>
    `${i + 5} ${(12.5 + i * 0.41).toFixed(3)} 0 ${3000 + ((i * 37) % 500)} ${(95.5 + (i % 7)).toFixed(1)} ${(0.002 * (i + 1)).toFixed(4)} 24.1 100000 0 0 0 0 0 0`,
);

const draftFrom = (sample: string[], d: Detection = detectFormat(sample)) =>
  buildDraft({
    id: "my-detector",
    name: "My detector",
    authorUid: "uidAuthor00000000000",
    detection: d,
    fields: proposeMappings(d.columns).map((p) => p.field),
    now: Date.UTC(2026, 11, 20),
  });

describe("format detection", () => {
  it("reads the MuNRa sample: tab separator, header names, a trailing text column", () => {
    const d = detectFormat(MUNRA_SAMPLE);
    expect(d.kind).toBe("columns");
    expect(d.separator).toBe("tab");
    expect(d.columns).toHaveLength(10);
    expect(d.headerLines).toEqual([MUNRA_SAMPLE[0]]);
    expect(d.columns[1]).toMatchObject({ name: "TimeStamp[ms]", monotonic: true, integer: true });
    expect(d.columns[9]).toMatchObject({ numeric: false, constant: true });
    expect(d.columns[8]).toMatchObject({ constant: true, min: 0, max: 0 });
    expect(d.dataLines).toHaveLength(5);
  });

  it("detects comma, semicolon and whitespace columns, JSON and key-value lines", () => {
    expect(detectFormat(["1,10,2.5", "2,20,2.6", "3,30,2.4"]).separator).toBe("comma");
    expect(detectFormat(["1;10;2.5", "2;20;2.6"]).separator).toBe("semicolon");
    expect(detectFormat(["1 10 2.5", "2  20 2.6"]).separator).toBe("whitespace");
    const j = detectFormat(['{"n": 1, "t": 100}', '{"n": 2, "t": 230}', "# comment"]);
    expect(j.kind).toBe("json");
    expect(j.headerLines).toEqual(["# comment"]);
    expect(j.columns.map((c) => c.source)).toEqual(["n", "t"]);
    const kv = detectFormat(["N 1 T 100 ADC 300", "N 2 T 230 ADC 280"]);
    expect(kv.kind).toBe("keyValue");
    expect(kv.columns.find((c) => c.source === "T")).toMatchObject({ monotonic: true });
  });

  it("keeps an empty cell of a delimited line in its column", () => {
    const d = detectFormat(["1,,3", "2,5,6", "3,7,9"]);
    expect(d.columns).toHaveLength(3);
    expect(d.columns[1]!.numeric).toBe(false);
  });
});

describe("proposed mapping", () => {
  it("maps the MuNRa columns by name and leaves unknown ones ignored", () => {
    const p = proposeMappings(detectFormat(MUNRA_SAMPLE).columns).map((x) => x.field);
    expect(p.map((f) => f.quantity)).toEqual([
      "eventId",
      "deviceTime",
      "adc",
      "ignored", // second ADC column
      "amplitude",
      "pressure",
      "temperature",
      "ignored", // no name, not monotonic
      "ignored", // constant 0
      "ignored", // text
    ]);
    expect(p[1]!.unit).toBe("ms");
    expect(p[5]!.unit).toBe("Pa");
    expect(p.filter((f) => f.quantity !== "ignored").every((f) => f.unverified === true)).toBe(
      true,
    );
  });

  it("recognises a counter and a clock from their values when there are no names", () => {
    const p = proposeMappings(detectFormat(V3X_SAMPLE).columns).map((x) => x.field.quantity);
    expect(p[0]).toBe("eventId");
    expect(p[1]).toBe("deviceTime");
    expect(p.slice(2).every((q) => q === "ignored" || q === "deviceTime")).toBe(true);
    expect(p.filter((q) => q === "deviceTime")).toHaveLength(1);
  });
});

describe("draft and validation", () => {
  it("rebuilds a MuNRa type that parses every data line with the agent's parser", () => {
    const type = draftFrom(MUNRA_SAMPLE);
    expect(type.status).toBe("draft");
    expect(type.timeSource).toEqual({ kind: "deviceMs" });
    expect(type.counterSemantics).toBe("eventId");
    const v = validateAgainstSample(type, MUNRA_SAMPLE);
    expect(v.headers).toBe(1);
    expect(v.parsedFraction).toBeGreaterThanOrEqual(0.99);
    expect(v.problems).toEqual([]);
    expect(v.ranges.pressureHpa?.min).toBeCloseTo(764.936, 3);
  });

  it("rebuilds a v3X type that parses its sample and reads seconds", () => {
    const type = draftFrom(V3X_SAMPLE);
    expect(type.timeSource).toEqual({ kind: "deviceS" });
    const v = validateAgainstSample(type, V3X_SAMPLE);
    expect(v.parsedFraction).toBe(1);
    expect(v.problems).toEqual([]);
  });

  it("blocks publishing when the counter decreases, time is missing or lines do not parse", () => {
    const d = detectFormat(["5 100", "3 200", "9 300"]);
    const type = buildDraft({
      id: "bad",
      name: "Bad",
      authorUid: "uidAuthor00000000000",
      detection: d,
      fields: [
        { source: 0, quantity: "eventId", unit: "count" },
        { source: 1, quantity: "adc", unit: "adc" },
      ],
      now: 1,
    });
    expect(type.timeSource).toEqual({ kind: "host" });
    const v = validateAgainstSample(type, ["5 100", "3 200", "x y", "a b", "c d"]);
    expect(v.problems.some((p) => p.includes("decreases 1 times"))).toBe(true);
    expect(v.problems.some((p) => p.includes("80 %"))).toBe(true);
    expect(v.malformed[0]).toMatchObject({ line: 3, text: "x y" });
    const clock = { ...type, timeSource: { kind: "deviceMs" as const } };
    expect(validateAgainstSample(clock, ["5 100"]).problems.join()).toContain("device time");
  });

  it("refuses a draft the contract does not accept", () => {
    expect(() =>
      buildDraft({
        id: "Not An Id!",
        name: "x",
        authorUid: "uidAuthor00000000000",
        detection: detectFormat(["1 2"]),
        fields: [{ source: 0, quantity: "eventId", unit: "count" }],
        now: 1,
      }),
    ).toThrow();
  });

  it("reads a monotonic dead-time column as cumulative and records a fork", () => {
    const d = detectFormat(["1 10 5", "2 20 9", "3 30 15"]);
    const type = buildDraft({
      id: "fork",
      name: "Fork",
      authorUid: "uidAuthor00000000000",
      detection: d,
      fields: [
        { source: 0, quantity: "eventId", unit: "count" },
        { source: 1, quantity: "deviceTime", unit: "us" },
        { source: 2, quantity: "deadTime", unit: "ms" },
      ],
      now: 1,
      forkedFrom: { id: "munra", version: 2 },
    });
    expect(type.deadTimeSemantics).toEqual({ kind: "cumulative", unit: "ms", unverified: true });
    expect(type.timeSource).toEqual({ kind: "deviceUs" });
    expect(type.forkedFrom).toEqual({ id: "munra", version: 2 });
  });
});

describe("catalogue lifecycle", () => {
  it("lets authors publish, ask for review and withdraw; only admins verify", () => {
    expect(allowedTransitions("draft", "author")).toEqual(["community"]);
    expect(allowedTransitions("community", "author")).toEqual(["review", "draft"]);
    expect(allowedTransitions("review", "author")).toEqual(["draft"]);
    expect(allowedTransitions("review", "author")).not.toContain("verified");
    expect(allowedTransitions("review", "admin")).toContain("verified");
    expect(allowedTransitions("verified", "other")).toEqual([]);
    expect(allowedTransitions("builtin", "admin")).toEqual([]);
  });

  it("counts open reports only", () => {
    const f = (kind: "comment" | "report", resolved: boolean): v2.DeviceTypeFeedback => ({
      schemaVersion: 2,
      id: `f${Math.random().toString(36).slice(2, 10)}`,
      typeId: "t",
      authorUid: "uidAuthor00000000000",
      kind,
      body: "x",
      resolved,
      createdAt: 1,
    });
    expect(openReports([f("report", false), f("report", true), f("comment", false)])).toBe(1);
  });
});

describe("parser: JSON and key-value lines", () => {
  const base = draftFrom(MUNRA_SAMPLE);
  const typed = (
    kind: "json" | "keyValue",
    fields: v2.FieldMapping[],
    over: Partial<v2.DeviceType> = {},
  ): v2.DeviceType => ({ ...base, parser: { kind, fields }, ...over });
  const fields: v2.FieldMapping[] = [
    { source: "n", quantity: "eventId", unit: "count" },
    { source: "t", quantity: "deviceTime", unit: "s" },
    { source: "p", quantity: "pressure", unit: "hPa" },
    { source: "a", quantity: "amplitude", unit: "V" },
    { source: "d", quantity: "deadTime", unit: "percent" },
    { source: "c", quantity: "coincidenceFlag", unit: "flag" },
  ];

  it("reads a JSON object and refuses what is not one", () => {
    const p = createParser(typed("json", fields));
    expect(p.parse('{"n": 3, "t": 1.5, "p": 765.1, "a": 0.2, "d": 1.5, "c": 1}')).toEqual({
      kind: "event",
      event: {
        eventId: 3,
        deviceTimeMs: 1500,
        pressureHpa: 765.1,
        amplitude: { value: 0.2, unit: "V" },
        deadPercent: 1.5,
        coincidence: true,
      },
    });
    expect(p.parse("not json").kind).toBe("malformed");
    expect(p.parse("[1, 2]").kind).toBe("malformed");
    expect(p.parse('{"n": "three"}').kind).toBe("malformed");
    expect(p.parse('{"other": 1}')).toEqual({ kind: "malformed", reason: "no usable field" });
  });

  it("reads key-value pairs and refuses a non-numeric value", () => {
    const p = createParser(typed("keyValue", fields));
    expect(p.parse("n 7 t 2 p 760")).toMatchObject({
      kind: "event",
      event: { eventId: 7, deviceTimeMs: 2000, pressureHpa: 760 },
    });
    expect(p.parse("n seven").kind).toBe("malformed");
  });

  it("looks up built-in types by id and names the known ones when it fails", () => {
    expect(builtinDeviceType("munra", v2.BUILTIN_DEVICE_TYPES).id).toBe("munra");
    expect(() => builtinDeviceType("nope", v2.BUILTIN_DEVICE_TYPES)).toThrow(/munra/);
  });
});

describe("proposed mapping by name", () => {
  it("reads units from names and recognises flags, dead time and hPa", () => {
    const d = detectFormat([
      "id Time(s) Press Dead[%] Coinc Volts[V]",
      "1 0.5 765.2 1.1 0 0.20",
      "2 0.9 765.3 1.0 1 0.30",
      "3 1.4 765.1 1.2 0 0.25",
    ]);
    const p = proposeMappings(d.columns).map((x) => [x.field.quantity, x.field.unit]);
    expect(p).toEqual([
      ["eventId", "count"],
      ["deviceTime", "s"],
      ["pressure", "hPa"],
      ["deadTime", "percent"],
      ["coincidenceFlag", "flag"],
      ["amplitude", "V"],
    ]);
  });
});

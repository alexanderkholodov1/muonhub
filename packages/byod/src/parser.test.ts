import { describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import { createParser } from "./parser.js";

const munra = createParser(v2.MUNRA);
const v3x = createParser(v2.COSMICWATCH_V3X);

describe("device-type parser", () => {
  it("parses a MuNRa line (v5 example) with unit conversions", () => {
    const r = munra.parse("270\t111753\t60\t1881\t0.9\t76501.6\t27.1\t46100\t0\tCOSMIC");
    expect(r.kind).toBe("event");
    if (r.kind !== "event") return;
    const { pressureHpa, ...rest } = r.event;
    expect(pressureHpa).toBeCloseTo(765.016, 9);
    expect(rest).toEqual({
      eventId: 270,
      deviceTimeMs: 111753,
      adc: 60,
      amplitude: { value: 0.9, unit: "mV" },
      temperatureC: 27.1,
      deadTimeUs: 46100,
      coincidence: false,
    });
  });

  it("reads the dead time of each event from real MuNRa lines (capture of 2026-12-07)", () => {
    // Device lines as sent by the laboratory detector; the dead time rises and falls (per event).
    const lines = [
      "4863297\t1996016712\t91\t2499\t1.3\t76497.9\t29.8\t44021\t0\tCOSMIC",
      "4863298\t1996016869\t64\t306\t0.4\t76497.9\t29.8\t6044\t0\tCOSMIC",
      "4863299\t1996017165\t73\t1978\t1.0\t76493.6\t29.9\t43938\t0\tCOSMIC",
      "4863301\t1996018682\t73\t2107\t1.1\t76516.0\t29.9\t81812\t0\tCOSMIC",
      "4863302\t1996018820\t67\t201\t0.3\t76516.0\t29.9\t6078\t0\tCOSMIC",
    ];
    const dead = lines.map((l) => {
      const r = munra.parse(l);
      return r.kind === "event" ? r.event.deadTimeUs : undefined;
    });
    expect(dead).toEqual([44021, 6044, 43938, 81812, 6078]);
    expect(v2.MUNRA.deadTimeSemantics).toEqual({ kind: "perEvent", unit: "us" });
  });

  it("treats header and comment lines as headers, not malformed", () => {
    expect(munra.parse("Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C]")).toEqual({
      kind: "header",
    });
    expect(munra.parse("# MuonHub virtual detector - synthetic data")).toEqual({ kind: "header" });
  });

  it("marks truncated or non-numeric lines malformed and never invents zeros", () => {
    expect(munra.parse("270 111753 60").kind).toBe("malformed");
    expect(munra.parse("270 111753 60 1881 abc 76501.6 27.1 46100 0 COSMIC").kind).toBe(
      "malformed",
    );
    expect(munra.parse("").kind).toBe("malformed");
  });

  it("converts seconds to milliseconds for v3X", () => {
    const r = v3x.parse("5 12.5 0 3000 95.5 0.002 24.1 100000 0 0 0 0 0 0");
    expect(r.kind).toBe("event");
    if (r.kind === "event") {
      expect(r.event.deviceTimeMs).toBe(12500);
      expect(r.event.deadTimeUs).toBe(2000);
      expect(r.event.pressureHpa).toBe(1000);
    }
  });
});

describe("hostile lines", () => {
  it("a long run of digits is refused at once", () => {
    const parser = createParser(v2.MUNRA);
    const at = performance.now();
    expect(parser.parse(`${"1".repeat(200_000)}x\t1\t1`).kind).toBe("malformed");
    expect(performance.now() - at).toBeLessThan(500);
  });
});

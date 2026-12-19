import { describe, expect, it } from "vitest";
import { DeviceTypeSchema } from "./device-type.js";
import { BUILTIN_DEVICE_TYPES } from "./device-types/builtin.js";
import { SEISMOMETER_GENERIC } from "./device-types/seismometer.js";
import {
  SampledMinuteRecordSchema,
  SeismicEventSchema,
  sampledMinuteKey,
  seismicEventKey,
} from "./sampled.js";

const TS = Date.UTC(2026, 11, 19, 12, 0);
const recipe = { id: "seismic-minute-features" as const, version: 1 };
const channel = {
  channel: 0,
  samples: 6000,
  mean: 2048,
  rms: 2.1,
  peak: 9,
  min: 2039,
  max: 2057,
  bandRms: 1.2,
  triggers: 0,
  warmup: false,
};

describe("sampled-stream contracts", () => {
  it("the seismometer is a built-in sampled device type, every mapping unverified", () => {
    expect(DeviceTypeSchema.parse(SEISMOMETER_GENERIC).sampling?.rateHz).toBe(100);
    expect(BUILTIN_DEVICE_TYPES.map((t) => t.id)).toContain("seismometer-generic");
    expect(SEISMOMETER_GENERIC.parser.fields.every((f) => f.unverified === true)).toBe(true);
    expect(SEISMOMETER_GENERIC.sampling?.unverified).toBe(true);
  });

  it("accepts a complete minute and a warm-up minute without band values", () => {
    const base = { schemaVersion: 2, ts: TS, sessionId: "s1", recipe, rateHz: 100, unit: "count" };
    expect(SampledMinuteRecordSchema.safeParse({ ...base, channels: [channel] }).success).toBe(
      true,
    );
    const warm = {
      channel: 1,
      samples: 6000,
      mean: 1,
      rms: 1,
      peak: 1,
      min: 0,
      max: 2,
      warmup: true,
    };
    expect(SampledMinuteRecordSchema.safeParse({ ...base, channels: [warm] }).success).toBe(true);
  });

  it("rejects 0 standing in for an absent value, duplicates and inconsistent records", () => {
    const base = { schemaVersion: 2, ts: TS, sessionId: "s1", recipe, rateHz: 100, unit: "count" };
    const bad = (channels: unknown[], over: object = {}) =>
      SampledMinuteRecordSchema.safeParse({ ...base, ...over, channels }).success;
    expect(bad([{ ...channel, warmup: true }])).toBe(false);
    expect(bad([{ ...channel, bandRms: undefined }])).toBe(false);
    expect(bad([{ ...channel, mean: 3000 }])).toBe(false);
    expect(bad([channel, channel])).toBe(false);
    expect(bad([channel], { ts: TS + 1 })).toBe(false);
    expect(bad([channel], { unit: "m/s" })).toBe(false);
  });

  it("validates catalogue events and their keys", () => {
    const e = {
      schemaVersion: 2,
      sessionId: "s1",
      recipe,
      channel: 2,
      onsetTs: TS + 1234,
      endTs: TS + 4234,
      durationMs: 3000,
      peak: 40,
      maxRatio: 6.2,
      truncated: false,
    };
    expect(SeismicEventSchema.safeParse(e).success).toBe(true);
    expect(SeismicEventSchema.safeParse({ ...e, durationMs: 10 }).success).toBe(false);
    expect(seismicEventKey(e)).toBe(`${TS + 1234}c2`);
    expect(sampledMinuteKey(TS)).toBe(String(TS));
    expect(sampledMinuteKey(5)).toBe("0000000000005");
  });
});

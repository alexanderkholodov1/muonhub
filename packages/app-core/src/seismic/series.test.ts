import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { countFlags } from "./flags.js";
import { channelsOf, featureSeries, isSampledDeviceType, sampledCoverage } from "./series.js";

const MINUTE = 60_000;
const T0 = 1_766_000_000_000 - (1_766_000_000_000 % MINUTE);

const channel = (
  c: number,
  over: Partial<v2.SampledMinuteRecord["channels"][number]> = {},
): v2.SampledMinuteRecord["channels"][number] => ({
  channel: c,
  samples: 6000,
  mean: 0,
  rms: 10,
  peak: 40,
  min: -40,
  max: 40,
  bandRms: 3,
  triggers: 0,
  warmup: false,
  ...over,
});

const minute = (
  ts: number,
  channels: v2.SampledMinuteRecord["channels"] = [channel(0)],
): v2.SampledMinuteRecord => ({
  schemaVersion: 2,
  ts,
  sessionId: "s1",
  recipe: { id: "seismic-minute-features", version: 1 },
  rateHz: 100,
  unit: "count",
  channels,
});

describe("sampled-stream helpers", () => {
  it("leaves a gap (null), never 0, where a minute is missing or a value is absent", () => {
    const warm = channel(0, { warmup: true });
    delete (warm as { bandRms?: number }).bandRms;
    delete (warm as { triggers?: number }).triggers;
    const s = featureSeries(
      [minute(T0, [warm]), minute(T0 + 2 * MINUTE)],
      0,
      "bandRms",
      T0,
      T0 + 3 * MINUTE,
    );
    expect(s.y).toEqual([null, null, 3]);
    expect(s.x).toEqual([T0 / 1000, (T0 + MINUTE) / 1000, (T0 + 2 * MINUTE) / 1000]);
  });

  it("measures coverage over the minutes of the range only", () => {
    const ms = [minute(T0), minute(T0 + MINUTE), minute(T0 + 9 * MINUTE)];
    expect(sampledCoverage(ms, T0, T0 + 4 * MINUTE)).toBe(50);
    expect(sampledCoverage(ms, T0, T0)).toBe(0);
  });

  it("lists channels in order and recognises the seismic device type", () => {
    expect(
      channelsOf([minute(T0, [channel(2), channel(0)]), minute(T0 + MINUTE, [channel(1)])]),
    ).toEqual([0, 1, 2]);
    expect(isSampledDeviceType("seismometer-generic")).toBe(true);
    expect(isSampledDeviceType("munra")).toBe(false);
    expect(isSampledDeviceType(undefined)).toBe(false);
  });

  it("counts minutes flagged by the seismic channel by reason", () => {
    const quiet = Array.from({ length: 20 }, (_, i) => minute(T0 + i * MINUTE));
    const loud = minute(T0 + 20 * MINUTE, [channel(0, { bandRms: 500, triggers: 1 })]);
    const particle = [...quiet, loud].map((m) => ({ ts: m.ts }) as v2.MinuteRecord);
    particle.push({ ts: T0 + 30 * MINUTE } as v2.MinuteRecord);
    const counts = countFlags(particle, [...quiet, loud]);
    expect(counts.vibration).toBe(1);
    expect(counts.event).toBe(1);
    expect(counts["no-seismic-data"]).toBe(1);
  });
});

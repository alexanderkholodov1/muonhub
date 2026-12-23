import { describe, expect, it } from "vitest";
import {
  CounterUnwrapper,
  alignMinutes,
  correctedTime,
  deviceToHostTime,
  timeUncertaintyMs,
} from "./alignment.js";
import type { ChannelMinuteFeatures } from "./features.js";
import { ols } from "./regression.js";
import { flagSystematics, relativeThresholds } from "./systematics.js";
import { gaussianSource } from "./test-helpers.js";

const T0 = Date.UTC(2026, 11, 19, 0, 0, 0);

describe("time alignment", () => {
  it("unwraps a 32-bit millisecond counter", () => {
    const u = new CounterUnwrapper(32);
    expect(u.next(4294967000)).toEqual({ kind: "ok", value: 4294967000 });
    expect(u.next(200)).toEqual({ kind: "ok", value: 4294967296 + 200 });
    // Any other step back is a restart or a garbled line, and changes nothing here.
    expect(u.next(150)).toEqual({ kind: "backward" });
    expect(u.next(2 ** 32)).toEqual({ kind: "invalid" });
    expect(u.next(-1)).toEqual({ kind: "invalid" });
    expect(u.next(201)).toEqual({ kind: "ok", value: 4294967296 + 201 });
    // An uptime of 30 days in ms, then a restart: more than half the range, and no rollover.
    const long = new CounterUnwrapper(32);
    long.next(30 * 86_400_000);
    expect(long.next(0)).toEqual({ kind: "backward" });
    expect(new CounterUnwrapper().next(1e15)).toEqual({ kind: "ok", value: 1e15 });
    expect(() => new CounterUnwrapper(4)).toThrow(RangeError);
  });

  it("maps device time to host and corrected time", () => {
    const host = deviceToHostTime(12_500, { deviceMs: 10_000, hostTs: T0 });
    expect(host).toBe(T0 + 2500);
    expect(correctedTime(host, { source: "ntp", offsetMs: 30, measuredAt: T0 })).toBe(T0 + 2470);
  });

  it("states clock uncertainty by source and drift", () => {
    expect(timeUncertaintyMs({ source: "gps", offsetMs: 0, measuredAt: T0 }, T0)).toBe(1);
    expect(
      timeUncertaintyMs(
        { source: "rtc", offsetMs: 0, driftPpm: 2, measuredAt: T0 },
        T0 + 86_400_000,
      ),
    ).toBeCloseTo(1172.8, 6);
    expect(timeUncertaintyMs({ source: "none", offsetMs: 0, measuredAt: T0 }, T0)).toBe(Infinity);
  });

  it("joins minutes, keeps missing sides missing and flags uncertain clocks", () => {
    const rows = alignMinutes(
      [
        { ts: T0, v: 1 },
        { ts: T0 + 60_000, v: 2 },
      ],
      [
        { ts: T0 + 60_000, w: 3 },
        { ts: T0 + 120_000, w: 4 },
      ],
      { source: "ntp", offsetMs: 0, measuredAt: T0 },
      { source: "gps", offsetMs: 0, measuredAt: T0 },
    );
    expect(rows.map((r) => [r.ts, r.a?.v, r.b?.w])).toEqual([
      [T0, 1, undefined],
      [T0 + 60_000, 2, 3],
      [T0 + 120_000, undefined, 4],
    ]);
    expect(rows[0]).not.toHaveProperty("b");
    expect(rows[1]?.uncertain).toBe(false);
    expect(alignMinutes([{ ts: T0 }], [])[0]?.uncertain).toBe(true);
    expect(() => alignMinutes([{ ts: T0 + 1 }], [])).toThrow(RangeError);
    expect(() => alignMinutes([{ ts: T0 }, { ts: T0 }], [])).toThrow(RangeError);
  });
});

function ch(channel: number, over: Partial<ChannelMinuteFeatures> = {}): ChannelMinuteFeatures {
  return {
    channel,
    samples: 6000,
    mean: 100,
    rms: 2,
    peak: 8,
    min: 90,
    max: 110,
    bandRms: 1,
    triggers: 0,
    warmup: false,
    ...over,
  };
}

describe("systematics flags", () => {
  it("flags vibration, events, tilt, warm-up and missing seismic minutes", () => {
    const seismic = [
      { ts: T0, channels: [ch(0), ch(1), ch(2)] },
      { ts: T0 + 60_000, channels: [ch(0, { bandRms: 9 }), ch(1), ch(2)] },
      { ts: T0 + 120_000, channels: [ch(0, { triggers: 2 }), ch(1, { mean: 180 }), ch(2)] },
      {
        ts: T0 + 180_000,
        channels: [
          {
            channel: 0,
            samples: 6000,
            mean: 100,
            rms: 2,
            peak: 8,
            min: 90,
            max: 110,
            warmup: true,
          },
          ch(1),
          ch(2),
        ],
      },
    ];
    const flags = flagSystematics(
      [T0, T0 + 60_000, T0 + 120_000, T0 + 180_000, T0 + 240_000],
      seismic,
      {
        bandRms: 5,
        tiltCounts: 20,
        horizontalChannels: [1, 2],
        events: true,
      },
    );
    expect(flags.map((f) => f.reasons)).toEqual([
      [],
      ["vibration"],
      ["event", "tilt"],
      ["warmup"],
      ["no-seismic-data"],
    ]);
    expect(flags[2]?.detail.join(" ")).toContain("80.0 counts");
  });
});

describe("covariate regression", () => {
  it("recovers planted pressure and temperature coefficients within 3 standard errors", () => {
    const g = gaussianSource(9);
    const n = 500;
    const pressure = Array.from({ length: n }, (_, i) => 730 + 3 * Math.sin(i / 20) + g());
    const temperature = Array.from({ length: n }, (_, i) => 18 + 4 * Math.cos(i / 31) + g());
    const y = pressure.map(
      (p, i) => 140 - 0.18 * (p - 730) + 0.05 * (temperature[i] as number) + 0.5 * g(),
    );
    y[7] = Number.NaN;
    const r = ols(y, { pressure, temperature });
    expect(r.status).toBe("ok");
    expect(r.names).toEqual(["pressure", "temperature"]);
    expect(Math.abs((r.coefficients[0] as number) + 0.18)).toBeLessThan(
      3 * (r.standardErrors[0] as number),
    );
    expect(Math.abs((r.coefficients[1] as number) - 0.05)).toBeLessThan(
      3 * (r.standardErrors[1] as number),
    );
    expect(r.used).toBe(n - 1);
    expect(r.residuals[7]).toBeNaN();
    expect(r.durbinWatson).toBeGreaterThan(1.5);
    expect(Math.abs(r.residualLag1)).toBeLessThan(0.2);
    expect(r.r2).toBeGreaterThan(0.3);
  });

  it("is not computable with too few rows or collinear covariates, and checks lengths", () => {
    expect(ols([1, 2], { a: [1, 2] }).status).toBe("not-computable");
    const x = Array.from({ length: 20 }, (_, i) => i);
    expect(ols(x, { a: x, b: x.map((v) => 2 * v) }).status).toBe("not-computable");
    expect(() => ols([1, 2, 3], { a: [1] })).toThrow(RangeError);
    const noCov = ols([1, 2, 3, 4, 5], {});
    expect(noCov.status).toBe("ok");
    expect(noCov.intercept).toBe(3);
  });
});

describe("relative systematics thresholds", () => {
  const ch = (channel: number, mean: number, bandRms?: number) => ({
    channel,
    samples: 6000,
    mean,
    rms: 1,
    peak: 1,
    min: -1,
    max: 1,
    warmup: bandRms === undefined,
    ...(bandRms === undefined ? {} : { bandRms, triggers: 0 }),
  });
  it("scales with the series and stays unflagged without band values", () => {
    const seismic = [1, 2, 3, 4, 5].map((i) => ({
      ts: T0 + i * 60_000,
      channels: [ch(0, 0, i), ch(1, 10 + i)],
    }));
    expect(relativeThresholds(seismic)).toEqual({
      bandRms: { 0: 15 },
      tiltCounts: { 1: 5 },
      horizontalChannels: [1, 2],
      events: true,
    });
    const none = relativeThresholds([{ ts: T0, channels: [ch(0, 0)] }], [], 3);
    expect(none).toMatchObject({ bandRms: {}, tiltCounts: {} });
    expect(flagSystematics([T0], [{ ts: T0, channels: [ch(0, 99, 7)] }], none)[0]?.reasons).toEqual(
      [],
    );
    // A channel of larger gain is measured by itself; a jump on a quiet one is not hidden by it.
    const mixed = Array.from({ length: 20 }, (_, i) => ({
      ts: T0 + i * 60_000,
      channels: [ch(0, 0, 100), ch(1, 0, 10), ch(2, 0, i === 7 ? 8 : 1)],
    }));
    const flags = flagSystematics(
      mixed.map((m) => m.ts),
      mixed,
      relativeThresholds(mixed),
    );
    expect(flags.flatMap((f, i) => (f.reasons.length > 0 ? [i] : []))).toEqual([7]);
    // A disconnected sensor prints one value for ever.
    const dead = [{ ts: T0, channels: [{ ...ch(0, 5, 0), min: 5, max: 5 }] }];
    expect(flagSystematics([T0], dead, relativeThresholds(dead))[0]?.reasons).toEqual([
      "no-signal",
    ]);
  });
});

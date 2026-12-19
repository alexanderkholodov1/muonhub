import { describe, expect, it } from "vitest";
import { alignSeries, binSeries, type MinuteCounts } from "./align.js";
import { normalizeSeries } from "./normalize.js";

const T0 = Date.UTC(2026, 0, 1);
const M = 60_000;
const minute = (i: number, n: number, liveMs?: number): MinuteCounts =>
  liveMs === undefined ? { ts: T0 + i * M, n } : { ts: T0 + i * M, n, liveMs };

describe("alignSeries", () => {
  it("sums counts and live time per bin; rate = ΣN/Σlive", () => {
    const a = [minute(0, 100, 50_000), minute(1, 140, 60_000)];
    const bins = binSeries(a, { fromTs: T0, toTs: T0 + 2 * M, binMs: 2 * M });
    expect(bins).toHaveLength(1);
    const b = bins[0];
    expect(b?.counts).toBe(240);
    expect(b?.liveS).toBeCloseTo(110, 12);
    expect(b?.uncorrected).toBe(false);
    expect(b?.coverage).toBe(1);
  });

  it("a gap is absent, never zero; bins need every series", () => {
    const a = [minute(0, 10, 60_000), minute(1, 10, 60_000), minute(2, 10, 60_000)];
    const b = [minute(0, 20, 60_000), minute(2, 20, 60_000)];
    const r = alignSeries([a, b], { fromTs: T0, toTs: T0 + 3 * M, binMs: M });
    expect(r.starts).toEqual([T0, T0 + 2 * M]);
    expect(r.absentBins).toBe(1);
    expect(r.totalBins).toBe(3);
    expect(r.values[1]?.map((v) => v.counts)).toEqual([20, 20]);
  });

  it("marks nominal minutes uncorrected and applies minimum coverage", () => {
    const a = [minute(0, 10), minute(1, 10, 60_000)];
    const bins = binSeries(a, { fromTs: T0, toTs: T0 + 4 * M, binMs: 2 * M, minCoverage: 0.75 });
    expect(bins[0]?.uncorrected).toBe(true);
    expect(bins[1]).toBeUndefined();
  });

  it("ignores duplicates and out-of-range minutes; validates input", () => {
    const a = [minute(0, 10, 60_000), minute(0, 99, 60_000), minute(-1, 5, 60_000)];
    const bins = binSeries(a, { fromTs: T0, toTs: T0 + M, binMs: M });
    expect(bins[0]?.counts).toBe(10);
    expect(() => binSeries([minute(0, -1)], { fromTs: T0, toTs: T0 + M, binMs: M })).toThrow();
    expect(() => binSeries([], { fromTs: T0, toTs: T0 + M, binMs: 1000 })).toThrow(RangeError);
    expect(() => binSeries([], { fromTs: T0, toTs: T0, binMs: M })).toThrow(RangeError);
    expect(() => binSeries([], { fromTs: T0, toTs: T0 + M, binMs: M, minCoverage: 0 })).toThrow();
    expect(() => alignSeries([], { fromTs: T0, toTs: T0 + M, binMs: M })).toThrow(RangeError);
  });
});

describe("normalizeSeries", () => {
  const bins = binSeries([minute(0, 100, 50_000), minute(1, 400, 50_000)], {
    fromTs: T0,
    toTs: T0 + 2 * M,
    binMs: M,
  }).filter((b) => b !== undefined);

  it("rate: N/live with σ = √N/live", () => {
    const r = normalizeSeries(bins, "rate");
    expect(r.points[0]?.value).toBeCloseTo(2, 12);
    expect(r.points[0]?.sigma).toBeCloseTo(0.2, 12);
  });

  it("uncorrected uses the nominal minute", () => {
    const r = normalizeSeries(bins, "uncorrected");
    expect(r.points[1]?.value).toBeCloseTo(400 / 60, 12);
    expect(r.points[1]?.uncorrected).toBe(true);
  });

  it("area divides by the active area; requires it", () => {
    const r = normalizeSeries(bins, "area", { areaCm2: 25 });
    expect(r.points[0]?.value).toBeCloseTo(2 / 25, 12);
    expect(r.unit).toBe("s⁻¹·cm⁻²");
    expect(() => normalizeSeries(bins, "area")).toThrow(RangeError);
  });

  it("baseline is relative to the series' own mean", () => {
    const r = normalizeSeries(bins, "baseline");
    // mean = 500/100 s = 5 s⁻¹; bin 0 = 2/5, bin 1 = 8/5.
    expect(r.points[0]?.value).toBeCloseTo(0.4, 12);
    expect(r.points[1]?.value).toBeCloseTo(1.6, 12);
    expect(r.points[1]?.sigma).toBeCloseTo(1.6 / 20, 12);
  });

  it("an empty bin keeps value 0 and a one-count σ; an all-zero baseline is absent", () => {
    const z = binSeries([minute(0, 0, 60_000)], { fromTs: T0, toTs: T0 + M, binMs: M }).filter(
      (b) => b !== undefined,
    );
    const r = normalizeSeries(z, "rate");
    expect(r.points[0]?.value).toBe(0);
    expect(r.points[0]?.sigma).toBeCloseTo(1 / 60, 12);
    expect(normalizeSeries(z, "baseline").points).toHaveLength(0);
  });
});

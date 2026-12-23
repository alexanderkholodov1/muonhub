import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { applyRecipe, type RecipeInput } from "./recipe.js";

const M = 60_000;
const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

const minutes = [
  { ts: T0, n: 120, liveMs: 50_000, pressureHpa: 770 },
  { ts: T0 + M, n: 60, liveMs: 60_000, pressureHpa: 768 },
  { ts: T0 + 3 * M, n: 90 },
];
const input: RecipeInput = { fromTs: T0, toTs: T0 + 4 * M, minutes };

describe("applyRecipe", () => {
  it("the raw view (no steps) gives the stored counts, uncorrected, gaps absent", () => {
    const r = applyRecipe(input, []);
    expect(r.points.map((p) => p.counts)).toEqual([120, 60, 90]);
    expect(r.points.map((p) => p.start)).toEqual([T0, T0 + M, T0 + 3 * M]);
    expect(r.points[0]?.value).toBeCloseTo(2, 12);
    expect(r.quantity).toBe("uncorrectedRate");
    expect(r.applied).toEqual([]);
    expect(r.cellKind).toBe("minute");
  });

  it("dead-time step divides by the measured live time; nominal minutes stay uncorrected", () => {
    const r = applyRecipe(input, [{ kind: "deadTime", enabled: true }]);
    expect(r.points[0]?.value).toBeCloseTo(120 / 50, 12);
    expect(r.points[0]?.uncorrected).toBe(false);
    expect(r.points[2]?.uncorrected).toBe(true);
    // One point without live time: the series as a whole is not a corrected rate, and it says why.
    expect(r.quantity).toBe("uncorrectedRate");
    expect(r.applied).toEqual(["deadTime"]);
    expect(r.notApplied).toEqual([{ step: "deadTime", reason: "missing-live-time" }]);
    const all = applyRecipe({ ...input, minutes: minutes.slice(0, 2) }, [
      { kind: "deadTime", enabled: true },
    ]);
    expect(all).toMatchObject({ quantity: "rate", applied: ["deadTime"], notApplied: [] });
    const none = applyRecipe({ ...input, minutes: minutes.slice(2) }, [
      { kind: "deadTime", enabled: true },
    ]);
    expect(none).toMatchObject({ quantity: "uncorrectedRate", applied: [] });
    const off = applyRecipe(input, [{ kind: "deadTime", enabled: false }]);
    expect(off).toMatchObject({ applied: [], notApplied: [] });
  });

  it("calibration valid at each minute (highest validFrom ≤ t) drives the pressure step", () => {
    const cals = [
      {
        version: 1,
        validFrom: 0,
        parameters: {
          betaPercentPerHpa: { value: -0.1, unit: "%/hPa" },
          p0Hpa: { value: 768, unit: "hPa" },
        },
      },
      {
        version: 2,
        validFrom: T0 + M,
        parameters: {
          betaPercentPerHpa: { value: -0.2, unit: "%/hPa" },
          p0Hpa: { value: 768, unit: "hPa" },
        },
      },
    ];
    const steps: v2.RecipeStep[] = [
      { kind: "calibration", mode: "valid-at-time" },
      { kind: "pressure", enabled: true, source: "calibration" },
    ];
    const r = applyRecipe({ ...input, calibrations: cals }, steps);
    // Minute 0: version 1, P − P0 = 2 → factor e^(0.002). Minute 1: version 2, P = P0.
    expect(r.points[0]?.value).toBeCloseTo((120 * Math.exp(0.002)) / 60, 12);
    expect(r.points[1]?.value).toBeCloseTo(1, 12);
    // Minute 3 has no pressure: absent from this view, counted, never zero.
    expect(r.points).toHaveLength(2);
    expect(r.excludedCells).toBe(1);
    expect(r.calibrationVersions).toEqual([1, 2]);
    expect(r.applied).toEqual(["calibration", "pressure"]);
    const fixed = applyRecipe({ ...input, calibrations: cals }, [
      { kind: "calibration", mode: "fixed", version: 2 },
      { kind: "pressure", enabled: true, source: "calibration" },
    ]);
    expect(fixed.calibrationVersions).toEqual([2]);
  });

  it("missing calibration or parameters are reported, not invented", () => {
    const r = applyRecipe(input, [
      { kind: "calibration", mode: "valid-at-time" },
      { kind: "pressure", enabled: true, source: "calibration" },
    ]);
    expect(r.notApplied).toContainEqual({ step: "calibration", reason: "missing-calibration" });
    expect(r.notApplied).toContainEqual({ step: "pressure", reason: "missing-parameter" });
    expect(r.points).toHaveLength(0);
    const fixed = applyRecipe(input, [
      { kind: "pressure", enabled: true, source: "fixed", betaPercentPerHpa: -0.12, p0Hpa: 768 },
    ]);
    expect(fixed.points).toHaveLength(2);
  });

  it("an amplitude threshold on minute records reports needs-event-data and filters nothing", () => {
    const r = applyRecipe(input, [
      { kind: "amplitudeThreshold", source: "value", value: 30, unit: "mV" },
    ]);
    expect(r.notApplied).toEqual([{ step: "amplitudeThreshold", reason: "needs-event-data" }]);
    expect(r.points.map((p) => p.counts)).toEqual([120, 60, 90]);
  });

  it("on hourly histograms the threshold is snapped up to an edge and saturated events kept", () => {
    const hours = [
      {
        hourStart: T0,
        completeMinutes: 60,
        n: 100,
        liveMs: 3_000_000,
        histogram: [40, 30, 20],
        saturated: 10,
      },
      { hourStart: T0 + H, completeMinutes: 60, n: 50 },
      { hourStart: T0 + 2 * H, completeMinutes: 30, n: 10, histogram: [5, 5, 0] },
    ];
    const r = applyRecipe(
      { fromTs: T0, toTs: T0 + 3 * H, minutes: [], hours, histogramEdges: [0, 10, 20, 30] },
      [
        { kind: "amplitudeThreshold", source: "value", value: 15, unit: "mV" },
        { kind: "deadTime", enabled: true },
        { kind: "bin", minutes: 60 },
      ],
    );
    expect(r.cellKind).toBe("hour");
    expect(r.effectiveThreshold).toBe(20);
    expect(r.points[0]?.counts).toBe(30);
    expect(r.points[0]?.value).toBeCloseTo(30 / 3000, 12);
    expect(r.points[1]?.counts).toBe(0);
    expect(r.points[1]?.uncorrected).toBe(true);
    expect(r.excludedCells).toBe(1);
    expect(r.applied).toContain("amplitudeThreshold");
    // From the calibration, missing: reported.
    const c = applyRecipe(
      { fromTs: T0, toTs: T0 + H, minutes: [], hours, histogramEdges: [0, 10, 20, 30] },
      [
        { kind: "amplitudeThreshold", source: "calibration" },
        { kind: "bin", minutes: 60 },
      ],
    );
    expect(c.notApplied).toContainEqual({
      step: "amplitudeThreshold",
      reason: "missing-parameter",
    });
    const high = applyRecipe(
      { fromTs: T0, toTs: T0 + H, minutes: [], hours, histogramEdges: [0, 10, 20, 30] },
      [
        { kind: "amplitudeThreshold", source: "value", value: 99 },
        { kind: "bin", minutes: 60 },
      ],
    );
    // Above the last edge the histogram cannot tell: nothing is filtered, and it says so.
    expect(high.notApplied).toEqual([{ step: "amplitudeThreshold", reason: "out-of-range" }]);
    expect(high.effectiveThreshold).toBeUndefined();
    const range = { fromTs: T0, toTs: T0 + H, minutes: [], hours, histogramEdges: [0, 10, 20, 30] };
    const adc = applyRecipe({ ...range, histogramUnit: "mV" }, [
      { kind: "amplitudeThreshold", source: "value", value: 15, unit: "adc" },
      { kind: "bin", minutes: 60 },
    ]);
    expect(adc.notApplied).toEqual([{ step: "amplitudeThreshold", reason: "unit-mismatch" }]);
    const stored = applyRecipe(
      {
        ...range,
        histogramUnit: "mV",
        calibrations: [
          { version: 1, validFrom: 0, parameters: { noiseThreshold: { value: 15, unit: "adc" } } },
        ],
      },
      [
        { kind: "calibration", mode: "valid-at-time" },
        { kind: "amplitudeThreshold", source: "calibration" },
        { kind: "bin", minutes: 60 },
      ],
    );
    expect(stored.points).toHaveLength(0);
    expect(stored.notApplied).toEqual([{ step: "amplitudeThreshold", reason: "unit-mismatch" }]);
  });

  it("σ_β moves a whole bin: it does not average down over its cells", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      ts: T0 + i * M,
      n: 6000,
      pressureHpa: 778,
    }));
    const r = applyRecipe(
      {
        fromTs: T0,
        toTs: T0 + H,
        minutes: many,
        calibrations: [
          {
            version: 1,
            validFrom: 0,
            parameters: {
              betaPercentPerHpa: { value: -0.1, unit: "%/hPa", uncertainty: 0.05 },
              p0Hpa: { value: 768, unit: "hPa" },
            },
          },
        ],
      },
      [
        { kind: "calibration", mode: "valid-at-time" },
        { kind: "pressure", enabled: true, source: "calibration" },
        { kind: "bin", minutes: 60 },
      ],
    );
    const p = r.points[0] as (typeof r.points)[number];
    // 0.05 %/hPa · 10 hPa = 0.5 % of the rate, in quadrature with 1/√N.
    expect(p.sigma / p.value).toBeCloseTo(Math.hypot(0.005, 1 / Math.sqrt(360_000)), 8);
  });

  it("two views of a range share their bins, whatever their time window", () => {
    const many = Array.from({ length: 180 }, (_, i) => ({ ts: T0 + i * M, n: 10 }));
    const r = applyRecipe({ fromTs: T0, toTs: T0 + 3 * H, minutes: many }, [
      { kind: "timeWindow", fromTs: T0 + 30 * M },
      { kind: "bin", minutes: 60 },
    ]);
    expect(r.points.map((p) => p.start)).toEqual([T0, T0 + H, T0 + 2 * H]);
    expect(r.points.map((p) => p.nominalS)).toEqual([1800, 3600, 3600]);
  });

  it("time window and bins aggregate with live-time weighting", () => {
    const r = applyRecipe(input, [
      { kind: "timeWindow", fromTs: T0, toTs: T0 + 2 * M },
      { kind: "deadTime", enabled: true },
      { kind: "bin", minutes: 2 },
    ]);
    expect(r.points).toHaveLength(1);
    expect(r.points[0]?.value).toBeCloseTo(180 / 110, 12);
    expect(r.points[0]?.sigma).toBeCloseTo(Math.sqrt(180) / 110, 12);
    expect(r.applied).toEqual(["timeWindow", "deadTime", "bin"]);
    expect(
      applyRecipe({ ...input, minutes: [...minutes, minutes[0] as (typeof minutes)[0]] }, [])
        .points,
    ).toHaveLength(3);
  });
});

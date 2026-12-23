import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import type { RecipeMinute } from "@muonhub/physics";
import { compare, stepsFor } from "./compute.js";
import {
  latestCalibration,
  mergeHourHistograms,
  nextCalibrationVersion,
} from "./calibration-helpers.js";
import { draftToSteps } from "./recipe-draft.js";
import { adjacentPairs } from "./assembly.js";

const MINUTE = 60_000;
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function minutes(scale: number, gapHours: readonly number[] = []): RecipeMinute[] {
  const out: RecipeMinute[] = [];
  for (let i = 0; i < 24 * 60; i++) {
    if (gapHours.includes(Math.floor(i / 60))) continue;
    const n = Math.round(scale * (600 + 200 * Math.sin((2 * Math.PI * i) / (24 * 60))));
    out.push({ ts: T0 + i * MINUTE, n, liveMs: MINUTE });
  }
  return out;
}

const options = {
  binMinutes: 60,
  normalization: "rate" as const,
  liveTime: true,
  minCoverage: 0.5,
  maxLagBins: 3,
  rollingBins: 6,
  offsetMinutes: 0,
  createdAt: T0,
};

describe("compare (spec 0095 FR4–FR7)", () => {
  it("aligns two series, leaves absent bins out and finds the scale and correlation", () => {
    const data = (scale: number, gaps: number[] = []) => ({
      fromTs: T0,
      toTs: T0 + 24 * HOUR,
      minutes: minutes(scale, gaps),
    });
    const r = compare(
      [
        { label: "A", streamId: "a", viewId: "raw", steps: [], data: data(1) },
        { label: "B", streamId: "b", viewId: "raw", steps: [], data: data(0.5, [3, 4]) },
      ],
      options,
    );
    expect(r.binMs).toBe(HOUR);
    expect(r.absentBins).toBe(2);
    expect(r.starts).toHaveLength(22);
    for (const p of r.ratio) expect(p.value).toBeCloseTo(2, 1);
    expect(r.pearson.r).toBeGreaterThan(0.99);
    expect(r.lag.best?.lag).toBe(0);
    expect(r.card.inputs).toHaveLength(2);
  });

  it("one bin width for all, bins of one grid, and no hour made of one minute", () => {
    const data = { fromTs: T0, toTs: T0 + 24 * HOUR, minutes: minutes(1) };
    const view = (label: string, steps: v2.RecipeStep[], d: typeof data = data) => ({
      label,
      streamId: label,
      viewId: "v",
      steps,
      data: d,
    });
    for (const [fine, coarse] of [
      [30, 60],
      [10, 60],
    ]) {
      const r = compare(
        [
          view("A", [{ kind: "bin", minutes: fine as number }]),
          view("B", [{ kind: "bin", minutes: coarse as number }]),
        ],
        { ...options, binMinutes: 10 },
      );
      expect(r.starts).toHaveLength(24);
      for (const p of r.ratio) expect(p.value).toBeCloseTo(1, 12);
      expect(r.series[0]?.map((p) => p.counts)).toEqual(r.series[1]?.map((p) => p.counts));
      expect(r.notes.join()).toContain("Bins of 60 min");
    }
    const late = compare(
      [view("A", []), view("B", [{ kind: "timeWindow", fromTs: T0 + HOUR / 2 }])],
      options,
    );
    expect(late.starts).toHaveLength(24); // half of the first hour is enough here
    const sparse = { ...data, minutes: data.minutes.filter((m, i) => i >= 60 || i === 0) };
    expect(compare([view("A", []), view("B", [], sparse)], options).starts).toHaveLength(23);
  });

  it("the diurnal profile is that of the view, not of the raw minutes", () => {
    const beta = -0.2;
    const wave = minutes(1).map((m, i) => {
      const pressureHpa = 768 + 5 * Math.sin((2 * Math.PI * i) / 1440);
      return {
        ...m,
        n: Math.round(60_000 * Math.exp((beta / 100) * (pressureHpa - 768))),
        pressureHpa,
      };
    });
    const data = { fromTs: T0, toTs: T0 + 24 * HOUR, minutes: wave };
    const steps: v2.RecipeStep[] = [
      { kind: "pressure", enabled: true, source: "fixed", betaPercentPerHpa: beta, p0Hpa: 768 },
    ];
    const r = compare(
      [
        { label: "raw", streamId: "a", viewId: "raw", steps: [], data },
        { label: "corrected", streamId: "a", viewId: "p", steps, data },
      ],
      options,
    );
    const spread = (i: number): number =>
      Math.max(...(r.diurnal[i] ?? []).map((b) => Math.abs((b.relative as number) - 1)));
    expect(spread(0)).toBeGreaterThan(0.008);
    expect(spread(1)).toBeLessThan(0.0002);
  });

  it("refuses fewer than two series", () => {
    expect(() => compare([], options)).toThrow(RangeError);
  });

  it("keeps the coarser bin and adds live time once", () => {
    const steps = stepsFor([{ kind: "bin", minutes: 1440 }], options);
    expect(steps).toEqual([
      { kind: "deadTime", enabled: true },
      { kind: "bin", minutes: 1440 },
    ]);
  });
});

describe("calibration helpers (spec 0095 FR18)", () => {
  it("merges hourly histograms with matching bins and keeps saturated apart", () => {
    const h = mergeHourHistograms(
      [{ histogram: [1, 2, 3], saturated: 1 }, { histogram: [4, 5, 6] }, { histogram: [9, 9] }, {}],
      [0, 10, 20, 30],
      "mV",
    );
    expect(h.status).toBe("ok");
    expect(h.counts).toEqual([5, 7, 9]);
    expect(h.saturated).toBe(1);
    expect(h.total).toBe(22);
    expect(mergeHourHistograms([{}], [0, 10], "mV").status).toBe("not-computable");
  });

  it("numbers the next version after the highest", () => {
    const cal = (version: number) => ({ version }) as v2.Calibration;
    expect(nextCalibrationVersion([])).toBe(1);
    expect(nextCalibrationVersion([cal(1), cal(3), cal(2)])).toBe(4);
    expect(latestCalibration([cal(1), cal(3), cal(2)])?.version).toBe(3);
  });
});

describe("recipe drafts and assembly pairs", () => {
  it("turns a draft into ordered recipe steps", () => {
    expect(
      draftToSteps({
        name: "p",
        calibration: true,
        threshold: "value",
        thresholdValue: 40,
        deadTime: true,
        pressure: "fixed",
        beta: -0.12,
        p0: 768,
        binMinutes: 60,
      }),
    ).toEqual([
      { kind: "calibration", mode: "valid-at-time" },
      { kind: "amplitudeThreshold", source: "value", value: 40 },
      { kind: "deadTime", enabled: true },
      { kind: "pressure", enabled: true, source: "fixed", betaPercentPerHpa: -0.12, p0Hpa: 768 },
      { kind: "bin", minutes: 60 },
    ]);
  });

  it("pairs devices from top to bottom", () => {
    const pairs = adjacentPairs([{ z: 0 }, { z: 20 }, { z: 10 }]);
    expect(pairs.map(([a, b]) => [a.z, b.z])).toEqual([
      [20, 10],
      [10, 0],
    ]);
  });
});

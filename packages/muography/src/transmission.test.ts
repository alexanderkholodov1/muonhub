import { describe, expect, it } from "vitest";
import { binIndex, binQuadrature } from "./acceptance.js";
import { IntegralFluxTable, USFQ_SITE } from "./flux.js";
import { plannedMuograph } from "./geometry.js";
import { minimumMomentum } from "./opacity.js";
import {
  binModelTransmission,
  exposureForContrast,
  exposureForPrecision,
  invertOpacity,
  opacityForTransmission,
  regionOpacity,
  transmissionRatio,
} from "./transmission.js";

const table = new IntegralFluxTable(USFQ_SITE);
const g = plannedMuograph({ zenithDeg: 60, azimuthDeg: 90 });
const q = binQuadrature(g, { index: binIndex(g, 0, 0), di: 0, dj: 0 });

describe("transmission ratio (FR8)", () => {
  it("point value, large-count error √(1/N_t + 1/N_s), and interval agreement at large N", () => {
    const t = transmissionRatio(2500, 7200, 10000, 3600);
    expect(t.value).toBeCloseTo(0.125, 12);
    expect(t.relativeErrorLargeCount).toBeCloseTo(Math.sqrt(1 / 2500 + 1 / 10000), 12);
    const half = (t.interval.upper - t.interval.lower) / 2 / t.value!;
    expect(Math.abs(half / t.relativeErrorLargeCount! - 1)).toBeLessThan(0.03);
    expect(t.interval.lower).toBeLessThan(0.125);
    expect(t.interval.upper).toBeGreaterThan(0.125);
  });

  it("zero target counts → upper limit only; zero sky counts → no point value", () => {
    const z = transmissionRatio(0, 3600, 50, 3600, { cl: 0.95 });
    expect(z.value).toBe(0);
    expect(z.interval.lower).toBe(0);
    // N = 50, k = 0: p_up = 1 − 0.025^(1/50); T_up = p/(1 − p).
    const p = 1 - 0.025 ** (1 / 50);
    expect(z.interval.upper).toBeCloseTo(p / (1 - p), 10);
    expect(z.relativeErrorLargeCount).toBeNull();
    const s = transmissionRatio(5, 3600, 0, 3600);
    expect(s.value).toBeNull();
    expect(s.interval.upper).toBe(Infinity);
    expect(() => transmissionRatio(1, 0, 1, 1)).toThrow();
  });

  it("model ratio correction divides T", () => {
    expect(transmissionRatio(100, 1, 100, 1, { targetOverSkyModelRatio: 2 }).value).toBeCloseTo(
      0.5,
      12,
    );
  });
});

describe("opacity (FR10)", () => {
  it("T(0) = 1, decreasing with X, and the inversion recovers X", () => {
    expect(binModelTransmission(q, table, 0, 10)).toBeCloseTo(1, 12);
    let prev = 1;
    for (const x of [10, 100, 1000, 5000]) {
      const t = binModelTransmission(q, table, x, 10)!;
      expect(t).toBeLessThan(prev);
      prev = t;
      expect(opacityForTransmission(q, table, t, 10) / x).toBeCloseTo(1, 4);
    }
    expect(opacityForTransmission(q, table, 1.2, 10)).toBe(0);
    expect(opacityForTransmission(q, table, 0, 10)).toBe(Infinity);
  });

  it("known answer: uniform X → T equals Φ(>p(X+X_det))/Φ(>p(X_det)) at the bin's directions", () => {
    const x = 500;
    const direct =
      table.above(minimumMomentum(x + 10), 0.5) / table.above(minimumMomentum(10), 0.5);
    expect(binModelTransmission(q, table, x, 10)! / direct).toBeGreaterThan(0.95);
    expect(binModelTransmission(q, table, x, 10)! / direct).toBeLessThan(1.05);
    // Field form gives the same answer.
    expect(binModelTransmission(q, table, () => x, 10)).toBeCloseTo(
      binModelTransmission(q, table, x, 10)!,
      14,
    );
  });

  it("interval maps monotonically; an upper limit on T gives a lower limit on X", () => {
    const t = transmissionRatio(400, 3600, 1600, 3600);
    const o = invertOpacity(q, table, t, 10);
    expect(o.lower).toBeLessThan(o.value!);
    expect(o.upper).toBeGreaterThan(o.value!);
    const z = invertOpacity(q, table, transmissionRatio(0, 3600, 100, 3600), 10);
    expect(z).toMatchObject({ kind: "lower-limit", value: null, upper: null });
    expect(z.lower).toBeGreaterThan(100);
  });

  it("says what the data do not give instead of an edge of the search", () => {
    const of = (nt: number, ns: number) =>
      invertOpacity(q, table, transmissionRatio(nt, 3600, ns, 3600), 10);
    const nothing = { value: null, lower: null, upper: null };
    expect(of(200, 100)).toMatchObject({ kind: "inconsistent", ...nothing });
    expect(of(0, 0)).toMatchObject({ kind: "not-computable", ...nothing });
    expect(of(102, 100)).toMatchObject({ kind: "upper-limit", value: null, lower: null });
    expect(of(102, 100).upper).toBeGreaterThan(0);
    expect(of(1, 0).kind).toBe("upper-limit"); // no sky track: only a bound
    // A telescope that looks down: its axis sees no sky.
    const down = plannedMuograph({ zenithDeg: 170, azimuthDeg: 0 });
    const below = binQuadrature(down, { index: binIndex(down, 0, 0), di: 0, dj: 0 });
    expect(binModelTransmission(below, table, 100, 10)).toBeNull();
    expect(invertOpacity(below, table, transmissionRatio(5, 1, 50, 1), 10).kind).toBe(
      "not-computable",
    );
    expect(() => opacityForTransmission(below, table, 0.5, 10)).toThrow(/no open sky/);

    const region = (nTarget: number, nSky: number) =>
      regionOpacity([{ quadrature: q, nTarget, nSky }], 3600, 3600, table, 10);
    expect(regionOpacity([], 1, 1, table, 10)).toMatchObject({
      kind: "not-computable",
      ...nothing,
    });
    expect(region(0, 0)).toMatchObject({ kind: "not-computable", ...nothing });
    expect(region(200, 100)).toMatchObject({ kind: "inconsistent", ...nothing });
    expect(region(0, 100)).toMatchObject({ kind: "lower-limit", value: null, upper: null });
    expect(region(0, 100).lower).toBeGreaterThan(1000);
    expect(region(105, 100)).toMatchObject({ kind: "upper-limit", value: null, lower: null });
  });

  it("region ML opacity recovers the X behind noiseless expected counts", () => {
    const x = 800;
    const bins = [0, 1, -1].map((di) => {
      const qq = binQuadrature(g, { index: binIndex(g, di, 0), di, dj: 0 });
      const t = binModelTransmission(qq, table, x, 10)!;
      return { quadrature: qq, nTarget: Math.round(20000 * t), nSky: 20000 };
    });
    const r = regionOpacity(bins, 3600, 3600, table, 10);
    expect(r.value! / x).toBeCloseTo(1, 2);
    expect(r.lower!).toBeLessThan(r.value!);
    expect(r.upper!).toBeGreaterThan(r.value!);
  });
});

describe("exposure (FR9)", () => {
  it("precision: ε = 10 %, r_s = 0.01 s⁻¹, T = 0.5, sky known → t = 1/(r T ε²) = 20000 s", () => {
    expect(exposureForPrecision(0.01, 0.5, 0.1)).toBeCloseTo(20000, 6);
    // Finite sky exposure costs more; an insufficient sky exposure is impossible.
    expect(exposureForPrecision(0.01, 0.5, 0.1, 200000)).toBeGreaterThan(20000);
    expect(exposureForPrecision(0.01, 0.5, 0.1, 5000)).toBe(Infinity);
    expect(() => exposureForPrecision(0, 0.5, 0.1)).toThrow();
  });

  it("contrast: t = k²(r₁ + r₂)/(r₁ − r₂)²", () => {
    expect(exposureForContrast(1, 0.5, 0.4, 3)).toBeCloseTo((9 * 0.9) / 0.01, 8);
    expect(exposureForContrast(1, 0.5, 0.5)).toBe(Infinity);
  });
});

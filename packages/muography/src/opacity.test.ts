import { describe, expect, it } from "vitest";
import { csdaRange, meanDensity, minimumMomentum, STANDARD_ROCK_CSDA } from "./opacity.js";

describe("opacity table (FR10)", () => {
  it("reproduces the PDG rows exactly at the nodes", () => {
    for (const [, p, x] of STANDARD_ROCK_CSDA) {
      expect(minimumMomentum(x)).toBeCloseTo(p / 1000, 9);
      expect(csdaRange(p / 1000)).toBeCloseTo(x, 6);
    }
  });

  it("10 GeV muon: CSDA range 4920 g/cm² (≈ 18.6 m of standard rock)", () => {
    expect(csdaRange(10.11)).toBeCloseTo(4920, 0);
    expect(4920 / 2.65 / 100).toBeCloseTo(18.57, 1);
  });

  it("is monotone, inverts, and extrapolates below the first row", () => {
    let prev = 0;
    for (let x = 1; x < 1e6; x *= 1.7) {
      const p = minimumMomentum(x);
      expect(p).toBeGreaterThan(prev);
      expect(csdaRange(p)).toBeCloseTo(x, 6);
      prev = p;
    }
    expect(minimumMomentum(0)).toBe(0);
    expect(csdaRange(0)).toBe(0);
    expect(minimumMomentum(10)).toBeGreaterThan(0.05);
    expect(minimumMomentum(10)).toBeLessThan(0.1764);
  });

  it("mean density needs a known path length", () => {
    expect(meanDensity(530, 200)).toBeCloseTo(2.65, 12);
    expect(() => meanDensity(1, 0)).toThrow();
  });
});

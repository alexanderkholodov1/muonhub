import { describe, expect, it } from "vitest";
import {
  assemblyExpectation,
  fluxPerCm2,
  gaussLegendre,
  opposedRectanglesViewFactor,
  pairAcceptance,
  singleAcceptanceCos2,
  type Plate,
} from "./geometry.js";

const plate = (z: number, size = 1, extra: Partial<Plate> = {}): Plate => ({
  x: 0,
  y: 0,
  z,
  widthCm: size,
  lengthCm: size,
  ...extra,
});

describe("Gauss–Legendre", () => {
  it("integrates polynomials of degree 2n−1 exactly", () => {
    const { nodes, weights } = gaussLegendre(4);
    let s = 0;
    nodes.forEach((x, i) => (s += (weights[i] as number) * x ** 6));
    expect(s).toBeCloseTo(2 / 7, 12);
    expect(gaussLegendre(1).weights[0]).toBeCloseTo(2, 12);
    expect(() => gaussLegendre(0)).toThrow(RangeError);
  });
});

describe("pair acceptance", () => {
  it("view factor of two opposed unit squares at unit distance = 0.19982", () => {
    expect(opposedRectanglesViewFactor(1, 1, 1)).toBeCloseTo(0.19982, 4);
    expect(() => opposedRectanglesViewFactor(0, 1, 1)).toThrow(RangeError);
  });

  it("quadrature matches the closed form: G = π·A·F", () => {
    const g = pairAcceptance(plate(0), plate(1)).etendue;
    expect(g).toBeCloseTo(Math.PI * opposedRectanglesViewFactor(1, 1, 1), 3);
    const near = pairAcceptance(plate(0, 5), plate(2, 5), { order: 8, panels: 4 }).etendue;
    expect(near / (Math.PI * 25 * opposedRectanglesViewFactor(5, 5, 2))).toBeCloseTo(1, 2);
  });

  it("far field: G → A₁A₂/d² for both weightings", () => {
    const a = pairAcceptance(plate(0, 5), plate(500, 5));
    expect(a.etendue / (625 / 250_000)).toBeCloseTo(1, 2);
    expect(a.etendueCos2 / (625 / 250_000)).toBeCloseTo(1, 2);
  });

  it("an offset or a tilt lowers the acceptance; validates sizes", () => {
    const base = pairAcceptance(plate(0, 5), plate(10, 5)).etendueCos2;
    const off = pairAcceptance(plate(0, 5), plate(10, 5, { x: 3 })).etendueCos2;
    const tilt = pairAcceptance(plate(0, 5), plate(10, 5, { tiltDeg: 45 })).etendueCos2;
    expect(off).toBeLessThan(base);
    expect(tilt).toBeLessThan(base);
    expect(() => pairAcceptance(plate(0, 0), plate(1))).toThrow(RangeError);
  });
});

describe("single plate and expectations", () => {
  it("cos² acceptance: horizontal A·π/2, vertical A·π/4", () => {
    expect(singleAcceptanceCos2(25)).toBeCloseTo((25 * Math.PI) / 2, 6);
    expect(singleAcceptanceCos2(1, 90)).toBeCloseTo(Math.PI / 4, 3);
    expect(() => singleAcceptanceCos2(0)).toThrow(RangeError);
  });

  it("flux per cm² with Poisson σ", () => {
    const f = fluxPerCm2(100, 10, 25);
    expect(f.flux).toBeCloseTo(0.4, 12);
    expect(f.sigma).toBeCloseTo(0.04, 12);
    expect(() => fluxPerCm2(-1, 1, 1)).toThrow(RangeError);
    expect(() => fluxPerCm2(1, 0, 1)).toThrow(RangeError);
  });

  it("expected pair rate and accidentals of a stacked pair", () => {
    const e = assemblyExpectation(plate(0, 5), plate(5, 5), 1, 1, 0.01);
    expect(e.expectedAccidentalRate).toBeCloseTo(0.02, 12);
    expect(e.geometricFraction).toBeGreaterThan(0);
    expect(e.geometricFraction).toBeLessThan(1);
    expect(e.expectedPairRate).toBeCloseTo(e.geometricFraction * 1, 12);
    expect(e.verticalIntensity).toBeCloseTo(1 / ((25 * Math.PI) / 2), 6);
    expect(() => assemblyExpectation(plate(0), plate(1), -1, 1, 0)).toThrow(RangeError);
  });
});

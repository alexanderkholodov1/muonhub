import { describe, expect, it } from "vitest";
import {
  chiSquareSurvival,
  clopperPearson,
  erf,
  gaussLegendre,
  incompleteBeta,
  incompleteGammaP,
  inverseIncompleteBeta,
  lnGamma,
  normalQuantile,
  poissonInterval,
} from "./stats.js";

describe("special functions", () => {
  it("lnGamma matches factorials and Γ(1/2) = √π", () => {
    expect(lnGamma(1)).toBeCloseTo(0, 12);
    expect(lnGamma(11)).toBeCloseTo(Math.log(3628800), 10);
    expect(lnGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12);
    expect(lnGamma(0.25)).toBeCloseTo(Math.log(3.625609908221908), 10);
    expect(() => lnGamma(0)).toThrow();
  });

  it("incomplete beta: closed forms I_x(1,b) = 1 − (1−x)^b, I_x(a,1) = x^a, symmetry", () => {
    expect(incompleteBeta(0.3, 1, 4)).toBeCloseTo(1 - 0.7 ** 4, 12);
    expect(incompleteBeta(0.8, 3, 1)).toBeCloseTo(0.8 ** 3, 12);
    expect(incompleteBeta(0.4, 2.5, 7) + incompleteBeta(0.6, 7, 2.5)).toBeCloseTo(1, 12);
    expect(incompleteBeta(0, 2, 2)).toBe(0);
    expect(incompleteBeta(1, 2, 2)).toBe(1);
    expect(inverseIncompleteBeta(incompleteBeta(0.37, 4, 9), 4, 9)).toBeCloseTo(0.37, 10);
    expect(inverseIncompleteBeta(0, 2, 2)).toBe(0);
    expect(inverseIncompleteBeta(1, 2, 2)).toBe(1);
    expect(() => incompleteBeta(0.5, 0, 1)).toThrow();
  });

  it("incomplete gamma and χ² survival: P(χ²₁ ≥ 3.841) = 0.05, P(χ²₁₀ ≥ 18.307) = 0.05", () => {
    expect(chiSquareSurvival(3.841458820694124, 1)).toBeCloseTo(0.05, 8);
    expect(chiSquareSurvival(18.307038053275146, 10)).toBeCloseTo(0.05, 8);
    expect(chiSquareSurvival(0, 3)).toBe(1);
    expect(incompleteGammaP(1, 2)).toBeCloseTo(1 - Math.exp(-2), 12);
    expect(incompleteGammaP(3, 0)).toBe(0);
    expect(() => chiSquareSurvival(1, 0)).toThrow();
    expect(() => incompleteGammaP(0, 1)).toThrow();
  });

  it("erf and normal quantile", () => {
    expect(erf(1)).toBeCloseTo(0.8427007929497149, 12);
    expect(erf(-0.5)).toBeCloseTo(-0.5204998778130465, 12);
    expect(erf(0)).toBe(0);
    expect(normalQuantile(0.975)).toBeCloseTo(1.959963984540054, 9);
    expect(normalQuantile(0.001)).toBeCloseTo(-3.090232306167813, 8);
    expect(normalQuantile(0.999)).toBeCloseTo(3.090232306167813, 8);
    expect(() => normalQuantile(1)).toThrow();
  });

  it("Gauss–Legendre integrates polynomials of degree 2n−1 exactly", () => {
    const { nodes, weights } = gaussLegendre(5);
    const s = nodes.reduce((a, x, i) => a + weights[i]! * x ** 8, 0);
    expect(s).toBeCloseTo(2 / 9, 13);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(2, 13);
  });
});

describe("counting intervals (FR8)", () => {
  it("Clopper–Pearson known answers", () => {
    // k = 0: upper = 1 − (α/2)^(1/n); k = n: lower = (α/2)^(1/n).
    const z = clopperPearson(0, 10, 0.95);
    expect(z.lower).toBe(0);
    expect(z.upper).toBeCloseTo(1 - 0.025 ** 0.1, 10);
    const f = clopperPearson(10, 10, 0.95);
    expect(f.lower).toBeCloseTo(0.025 ** 0.1, 10);
    expect(f.upper).toBe(1);
    // Tabulated: k = 5, n = 10, 95 %: [0.187086, 0.812914].
    const h = clopperPearson(5, 10, 0.95);
    expect(h.lower).toBeCloseTo(0.187086, 5);
    expect(h.upper).toBeCloseTo(0.812914, 5);
    expect(clopperPearson(0, 0).upper).toBe(1);
    expect(() => clopperPearson(3, 2)).toThrow();
  });

  it("Garwood Poisson interval known answers (n = 0: [0, 1.8410]; n = 10 at 95 %: [4.7954, 18.3904])", () => {
    const a = poissonInterval(0);
    expect(a.lower).toBe(0);
    expect(a.upper).toBeCloseTo(1.841, 3);
    const b = poissonInterval(10, 0.95);
    expect(b.lower).toBeCloseTo(4.7954, 3);
    expect(b.upper).toBeCloseTo(18.3904, 3);
    expect(() => poissonInterval(-1)).toThrow();
  });
});

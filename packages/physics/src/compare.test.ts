import { describe, expect, it } from "vitest";
import {
  blandAltman,
  chiSquareCompatibility,
  correlationTest,
  crossCorrelation,
  differenceSeries,
  diurnalProfile,
  effectiveSampleSizePair,
  pearson,
  ranks,
  ratioSeries,
  rollingCorrelation,
  spearman,
} from "./compare.js";
import type { NormalizedPoint } from "./normalize.js";
import { gaussian, mulberry32 } from "./test-helpers.js";

const pt = (start: number, counts: number, seconds = 60): NormalizedPoint => ({
  start,
  value: counts / seconds,
  sigma: Math.sqrt(Math.max(counts, 1)) / seconds,
  counts,
  uncorrected: false,
});

/** Poisson draw (Knuth for small means, normal approximation above 50). */
function poisson(rng: () => number, mean: number): number {
  if (mean > 50) return Math.max(0, Math.round(mean + Math.sqrt(mean) * gaussian(rng)));
  const l = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > l);
  return k - 1;
}

describe("ratio and difference", () => {
  it("propagates σ_R/R = √(1/N₁ + 1/N₂)", () => {
    const r = ratioSeries([pt(0, 400)], [pt(0, 100)]);
    expect(r[0]?.value).toBeCloseTo(4, 12);
    expect(r[0]?.sigma).toBeCloseTo(4 * Math.sqrt(1 / 400 + 1 / 100), 12);
  });

  it("drops bins with zero counts (never Infinity, never 0)", () => {
    expect(ratioSeries([pt(0, 0), pt(1, 5)], [pt(0, 5), pt(1, 0)])).toHaveLength(0);
  });

  it("difference σ adds in quadrature; grids must match", () => {
    const d = differenceSeries([pt(0, 300)], [pt(0, 400)]);
    expect(d[0]?.value).toBeCloseTo(-100 / 60, 12);
    expect(d[0]?.sigma).toBeCloseTo(Math.sqrt(700) / 60, 12);
    expect(() => differenceSeries([pt(0, 1)], [pt(1, 1)])).toThrow(RangeError);
    expect(() => differenceSeries([pt(0, 1)], [])).toThrow(RangeError);
  });
});

describe("correlation", () => {
  it("pearson and spearman known answers", () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 12);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 12);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeUndefined();
    expect(pearson([1, 2], [1, 2])).toBeUndefined();
    expect(() => pearson([1], [1, 2])).toThrow(RangeError);
    // Monotonic but nonlinear: Spearman 1, Pearson < 1.
    expect(spearman([1, 2, 3, 4, 5], [1, 8, 27, 64, 125])).toBeCloseTo(1, 12);
    expect(ranks([10, 20, 20, 30])).toEqual([1, 2.5, 2.5, 4]);
  });

  it("n_eff shrinks for autocorrelated pairs (Bretherton)", () => {
    const rng = mulberry32(21);
    const series = (phi: number): number[] => {
      let v = 0;
      return Array.from({ length: 20_000 }, () => (v = phi * v + gaussian(rng)));
    };
    // For AR(1) pairs the sum over lags is the known (1 − ρ₁ρ₂)/(1 + ρ₁ρ₂).
    const slow = effectiveSampleSizePair(series(0.5), series(0.5)) / 20_000;
    expect(slow).toBeGreaterThan(0.45);
    expect(slow).toBeLessThan(0.8);
    expect(effectiveSampleSizePair(series(0), series(0))).toBeLessThanOrEqual(20_000);
  });

  it("independent white noise is not significant; a shared signal is", () => {
    const rng = mulberry32(7);
    const x = Array.from({ length: 400 }, () => gaussian(rng));
    const y = Array.from({ length: 400 }, () => gaussian(rng));
    const none = correlationTest(x, y);
    expect(none.status).toBe("ok");
    expect(none.pValue).toBeGreaterThan(0.01);
    const z = x.map((v) => v + 0.5 * gaussian(rng));
    const yes = correlationTest(x, z, "spearman");
    expect(yes.pValue).toBeLessThan(1e-10);
    expect(correlationTest([1, 1, 1, 1], [1, 2, 3, 4]).status).toBe("not-computable");
    expect(correlationTest([1, 2, 3, 4], [2, 4, 6, 8]).pValue ?? 1).toBeGreaterThan(0.05);
  });

  it("random walks: n_eff is far below n, so p is honest", () => {
    const rng = mulberry32(3);
    let a = 0;
    let b = 0;
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < 500; i++) {
      a += gaussian(rng);
      b += gaussian(rng);
      x.push(a);
      y.push(b);
    }
    const r = correlationTest(x, y);
    expect(r.nEff).toBeLessThan(20);
  });

  it("cross-correlation finds a planted lag on the time grid", () => {
    const rng = mulberry32(11);
    const base = Array.from({ length: 300 }, () => gaussian(rng));
    const starts = base.map((_, i) => i * 60_000);
    const x = base;
    const y = base.map((_, i) => (i >= 3 ? (base[i - 3] as number) : gaussian(rng)));
    const cc = crossCorrelation(starts, x, y, 60_000, 5);
    expect(cc.best?.lag).toBe(3);
    expect(cc.best?.r).toBeGreaterThan(0.95);
    expect(cc.lags).toHaveLength(11);
    expect(() => crossCorrelation([0], [1, 2], [1], 60_000, 1)).toThrow(RangeError);
    expect(crossCorrelation([0, 1], [1, 2], [1, 2], 1, 0).best).toBeUndefined();
  });

  it("rolling correlation over a trailing time window", () => {
    const x = [1, 2, 3, 4, 5, 6];
    const y = [2, 4, 6, 8, 10, 12];
    const starts = x.map((_, i) => i);
    const r = rollingCorrelation(starts, x, y, 1, 3, 3);
    expect(r[1]?.r).toBeUndefined();
    expect(r[2]?.r).toBeCloseTo(1, 12);
    expect(r[5]?.n).toBe(3);
    expect(() => rollingCorrelation([0], [1], [], 1, 3)).toThrow(RangeError);
  });
});

describe("χ² compatibility", () => {
  it("two Poisson draws of the same shape are compatible; different shapes are not", () => {
    const rng = mulberry32(5);
    const shape = Array.from({ length: 200 }, (_, i) => 1 + 0.05 * Math.sin(i / 10));
    const a = shape.map((s, i) => pt(i, poisson(rng, 3000 * s)));
    const b = shape.map((s, i) => pt(i, poisson(rng, 1000 * s)));
    const ok = chiSquareCompatibility(a, b);
    expect(ok.scale).toBeCloseTo(3, 1);
    expect(ok.dof).toBe(199);
    expect(ok.pValue).toBeGreaterThan(0.001);
    const c = shape.map((s, i) => pt(i, poisson(rng, 1000 * (2 - s))));
    expect(chiSquareCompatibility(a, c).pValue).toBeLessThan(1e-6);
  });

  it("without a fitted scale dof = n; edge cases", () => {
    const r = chiSquareCompatibility([pt(0, 100), pt(1, 100)], [pt(0, 100), pt(1, 100)], false);
    expect(r.chi2).toBe(0);
    expect(r.dof).toBe(2);
    expect(chiSquareCompatibility([pt(0, 100)], [pt(0, 100)]).status).toBe("not-computable");
    expect(chiSquareCompatibility([pt(0, 1), pt(1, 1)], [pt(0, 0), pt(1, 0)]).status).toBe(
      "not-computable",
    );
  });
});

describe("Bland–Altman and diurnal profile", () => {
  it("bias and limits of agreement", () => {
    const a = [pt(0, 120), pt(1, 180), pt(2, 240)];
    const b = [pt(0, 60), pt(1, 120), pt(2, 180)];
    const r = blandAltman(a, b);
    expect(r.bias).toBeCloseTo(1, 12);
    expect(r.sd).toBeCloseTo(0, 12);
    expect(r.points[0]?.mean).toBeCloseTo(1.5, 12);
    expect(blandAltman([pt(0, 1)], [pt(0, 1)]).status).toBe("not-computable");
  });

  it("diurnal profile bins by local hour and is relative to the mean", () => {
    const H = 3_600_000;
    const minutes = [
      { ts: 0, n: 60, liveMs: 60_000 },
      { ts: 5 * H, n: 120, liveMs: 60_000 },
      { ts: 5 * H + 60_000, n: 120 },
    ];
    const utc = diurnalProfile(minutes);
    expect(utc.bins[0]?.rate).toBeCloseTo(1, 12);
    expect(utc.bins[5]?.rate).toBeCloseTo(2, 12);
    expect(utc.bins[5]?.relative).toBeCloseTo(2 / (300 / 180), 12);
    expect(utc.bins[3]?.rate).toBeUndefined();
    const local = diurnalProfile(minutes, -300);
    expect(local.bins[19]?.rate).toBeCloseTo(1, 12);
    expect(local.bins[0]?.rate).toBeCloseTo(2, 12);
    expect(diurnalProfile([{ ts: 0, n: 0, liveMs: 60_000 }]).bins[0]?.relative).toBeUndefined();
  });
});

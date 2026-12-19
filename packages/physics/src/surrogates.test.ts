import { describe, expect, it } from "vitest";
import { twoSidedTail } from "./math.js";
import {
  autocorrelation,
  blockLengthRule,
  circularBlockBootstrap,
  createPhaseSurrogates,
  createSeededRng,
  dft,
  pearsonCorrelation,
  periodogram,
  phaseRandomizedSurrogate,
  surrogateGenerator,
  surrogateTest,
} from "./surrogates.js";
import { gaussian } from "./test-helpers.js";

function ar1(n: number, phi: number, rng: () => number): number[] {
  const out: number[] = [];
  let v = gaussian(rng) / Math.sqrt(1 - phi * phi);
  for (let i = 0; i < n; i++) {
    v = phi * v + gaussian(rng);
    out.push(v);
  }
  return out;
}

/** Naive Pearson p-value assuming independent points (normal approximation of r·√(n−2)/√(1−r²)). */
function naivePearsonP(x: number[], y: number[]): number {
  const r = pearsonCorrelation(x, y);
  const t = (r * Math.sqrt(x.length - 2)) / Math.sqrt(1 - r * r);
  return twoSidedTail(Math.abs(t));
}

function slowDft(x: number[]): { re: number[]; im: number[] } {
  const n = x.length;
  const re: number[] = [];
  const im: number[] = [];
  for (let k = 0; k < n; k++) {
    let r = 0;
    let i = 0;
    for (let j = 0; j < n; j++) {
      r += (x[j] as number) * Math.cos((-2 * Math.PI * j * k) / n);
      i += (x[j] as number) * Math.sin((-2 * Math.PI * j * k) / n);
    }
    re.push(r);
    im.push(i);
  }
  return { re, im };
}

describe("dft", () => {
  it.each([1, 2, 8, 7, 12, 31])("matches the direct DFT for n = %i and inverts", (n) => {
    const rng = createSeededRng(n);
    const x = Array.from({ length: n }, () => rng() - 0.5);
    const fast = dft(x, new Float64Array(n));
    const slow = slowDft(x);
    for (let k = 0; k < n; k++) {
      expect(fast.re[k]).toBeCloseTo(slow.re[k] as number, 10);
      expect(fast.im[k]).toBeCloseTo(slow.im[k] as number, 10);
    }
    const back = dft(fast.re, fast.im, true);
    for (let j = 0; j < n; j++) {
      expect(back.re[j]).toBeCloseTo(x[j] as number, 12);
      expect(back.im[j]).toBeCloseTo(0, 12);
    }
  });

  it("handles the empty input and rejects mismatched parts", () => {
    expect(dft([], []).re.length).toBe(0);
    expect(() => dft([1, 2], [0])).toThrow(RangeError);
  });

  it("puts a pure cosine in its bin", () => {
    const n = 64;
    const x = Array.from({ length: n }, (_, j) => Math.cos((2 * Math.PI * 5 * j) / n));
    const p = periodogram(x);
    expect(p[5]).toBeCloseTo((n / 2) ** 2, 8);
    expect(p[4]).toBeCloseTo(0, 8);
  });
});

describe("phase-randomized surrogates", () => {
  it.each([256, 251])("keep the periodogram and the mean exactly (n = %i)", (n) => {
    const rng = createSeededRng(7);
    const x = ar1(n, 0.8, rng).map((v) => v + 10);
    const s = phaseRandomizedSurrogate(x, createSeededRng(99));
    expect(s).toHaveLength(n);
    const px = periodogram(x);
    const ps = periodogram(s);
    for (let k = 0; k < px.length; k++) {
      expect(Math.abs((ps[k] as number) - (px[k] as number))).toBeLessThanOrEqual(
        1e-9 * Math.max(1, px[k] as number),
      );
    }
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(s)).toBeCloseTo(mean(x), 9);
    // ... and are not the original series.
    expect(pearsonCorrelation(x, s)).toBeLessThan(0.9);
  });

  it("are reproducible from the seed and differ between draws", () => {
    const x = ar1(64, 0.5, createSeededRng(1));
    const gen = createPhaseSurrogates(x);
    const a = gen(createSeededRng(3));
    const b = gen(createSeededRng(3));
    const c = gen(createSeededRng(4));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("refuse gaps and too-short series", () => {
    expect(() => createPhaseSurrogates([1, 2])).toThrow(RangeError);
    expect(() => createPhaseSurrogates([1, Number.NaN, 3, 4])).toThrow(RangeError);
  });
});

describe("circular block bootstrap", () => {
  it("draws whole blocks of the original, wrapping around", () => {
    const x = Array.from({ length: 20 }, (_, i) => i);
    const s = circularBlockBootstrap(x, 5, createSeededRng(11));
    expect(s).toHaveLength(20);
    for (let b = 0; b < 4; b++) {
      for (let i = 1; i < 5; i++) {
        expect(s[b * 5 + i]).toBe(((s[b * 5] as number) + i) % 20);
      }
    }
  });

  it("rejects invalid block lengths", () => {
    expect(() => circularBlockBootstrap([1, 2, 3], 0, Math.random)).toThrow(RangeError);
    expect(() => circularBlockBootstrap([1, 2, 3], 4, Math.random)).toThrow(RangeError);
    expect(() => circularBlockBootstrap([1, 2, 3], 1.5, Math.random)).toThrow(RangeError);
  });

  it("chooses a block length from n^(1/3) and the e-folding time", () => {
    const white = Array.from({ length: 1000 }, (_, i) => (Math.sin(i * 12.9898) * 43758.5453) % 1);
    expect(blockLengthRule(white)).toBe(10); // ⌈1000^(1/3)⌉ = 10; white noise decorrelates at lag 1
    const red = ar1(1000, 0.95, createSeededRng(5));
    const tau = Math.round(-1 / Math.log(0.95)); // ≈ 19.5 for an AR(1)
    const l = blockLengthRule(red);
    expect(l).toBeGreaterThan(tau);
    expect(l).toBeLessThanOrEqual(250);
    // A series that never decorrelates hits the cap n/4.
    expect(blockLengthRule(Array.from({ length: 40 }, (_, i) => i))).toBe(10);
  });
});

describe("autocorrelation and Pearson", () => {
  it("has known values", () => {
    expect(autocorrelation([1, 2, 3], 0)).toBeCloseTo(1, 12);
    expect(autocorrelation([1, 2, 3], 5)).toBeNaN();
    expect(autocorrelation([2, 2, 2], 1)).toBeNaN();
    expect(autocorrelation([1, -1, 1, -1], 1)).toBeCloseTo(-0.75, 12);
    expect(pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 12);
    expect(pearsonCorrelation([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 12);
    expect(pearsonCorrelation([1, 2], [1, 2])).toBeNaN();
    expect(pearsonCorrelation([1, 1, 1], [1, 2, 3])).toBeNaN();
    expect(pearsonCorrelation([1, 2, 3], [1, 2])).toBeNaN();
  });
});

describe("surrogate test: false-positive rate and injected-signal recovery", () => {
  const n = 256;
  const trials = 200;
  const alpha = 0.05;
  // Binomial 99 % bound around α for 200 trials: α ± 2.576·√(α(1−α)/200) ≈ [0.010, 0.090].
  const upper = alpha + 2.576 * Math.sqrt((alpha * (1 - alpha)) / trials);

  // 19 surrogates: p ≤ 0.05 only when no surrogate is as extreme as the observed value, so under an
  // exchangeable null the test's size is exactly 1/20 = α. More surrogates sharpen the p-value but
  // do not change the false-positive rate this test checks, and cost five times more.
  const count = 19;

  it("keeps α on independent AR(1) pairs (φ = 0.9) where the naive test does not", () => {
    const rng = createSeededRng(20261219);
    let naive = 0;
    let phase = 0;
    let block = 0;
    for (let t = 0; t < trials; t++) {
      const x = ar1(n, 0.9, rng);
      const y = ar1(n, 0.9, rng);
      if (naivePearsonP(x, y) <= alpha) naive += 1;
      const p = surrogateTest(x, y, {
        statistic: pearsonCorrelation,
        method: { kind: "phase" },
        count,
        rng,
      });
      if (p.pValue <= alpha) phase += 1;
      const b = surrogateTest(x, y, {
        statistic: pearsonCorrelation,
        method: { kind: "block-bootstrap", blockLength: blockLengthRule(x) },
        count,
        rng,
      });
      if (b.pValue <= alpha) block += 1;
    }
    expect(naive / trials).toBeGreaterThan(0.15);
    expect(phase / trials).toBeLessThanOrEqual(upper);
    // The block bootstrap with the stated rule is slightly liberal on a strongly red series: it is
    // documented as approximate and held to a looser bound.
    expect(block / trials).toBeLessThanOrEqual(0.12);
  });

  it("recovers an injected signal", () => {
    const rng = createSeededRng(42);
    const x = ar1(n, 0.9, rng);
    const noise = ar1(n, 0.9, rng);
    const y = x.map((v, i) => 1.5 * v + (noise[i] as number));
    const r = surrogateTest(x, y, {
      statistic: pearsonCorrelation,
      method: { kind: "phase" },
      count: 199,
      rng,
    });
    expect(r.pValue).toBeLessThanOrEqual(0.01);
    expect(r.nullDistribution).toHaveLength(199);
  });

  it("never reports a p-value for a statistic that cannot be computed", () => {
    const r = surrogateTest([1, 1, 1, 1], [1, 2, 3, 4], {
      statistic: pearsonCorrelation,
      method: { kind: "phase" },
      count: 9,
      rng: createSeededRng(1),
    });
    expect(r.pValue).toBeNaN();
    expect(() =>
      surrogateTest([1, 2, 3], [1, 2, 3], {
        statistic: pearsonCorrelation,
        method: { kind: "phase" },
        count: 0,
        rng: Math.random,
      }),
    ).toThrow(RangeError);
  });

  it("builds generators for both methods", () => {
    const x = [1, 3, 2, 5, 4, 6];
    expect(surrogateGenerator(x, { kind: "phase" })(createSeededRng(1))).toHaveLength(6);
    expect(
      surrogateGenerator(x, { kind: "block-bootstrap", blockLength: 2 })(createSeededRng(1)),
    ).toHaveLength(6);
  });
});

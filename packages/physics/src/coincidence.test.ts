import { describe, expect, it } from "vitest";
import { delayHistogram, findCoincidences, scanWindows, type EventChannel } from "./coincidence.js";
import { gaussian, mulberry32 } from "./test-helpers.js";

/** Poisson process on [0, T) ms at `ratePerS`. */
function poissonTimes(rng: () => number, ratePerS: number, T: number): number[] {
  const out: number[] = [];
  let t = 0;
  for (;;) {
    t += (-Math.log(1 - rng()) / ratePerS) * 1000;
    if (t >= T) return out;
    out.push(t);
  }
}

const merge = (a: readonly number[], b: readonly number[]): number[] =>
  [...a, ...b].sort((x, y) => x - y);

describe("findCoincidences", () => {
  it("independent channels: observed ≈ 2·τc·N₁·N₂/T, and the empirical estimate agrees", () => {
    const rng = mulberry32(1);
    const T = 3_600_000;
    const a: EventChannel = { id: "a", times: poissonTimes(rng, 2, T) };
    const b: EventChannel = { id: "b", times: poissonTimes(rng, 2, T) };
    const r = findCoincidences([a, b], { require: ["a", "b"] }, 10);
    // Expected ≈ 2·0.01 s·2·2·3600 = 288.
    expect(r.accidentalAnalytic).toBeGreaterThan(260);
    expect(r.accidentalAnalytic).toBeLessThan(320);
    expect(Math.abs(r.observed - (r.accidentalAnalytic as number))).toBeLessThan(
      3 * Math.sqrt(r.accidentalAnalytic as number),
    );
    expect(Math.abs(r.accidentalEmpirical - (r.accidentalAnalytic as number))).toBeLessThan(
      3 * Math.sqrt((r.accidentalAnalytic as number) / 10) +
        3 * (r.accidentalAnalyticSigma as number),
    );
    expect(Math.abs(r.net)).toBeLessThan(3 * r.netSigma);
  });

  it("planted coincidences are recovered as the net count", () => {
    const rng = mulberry32(2);
    const T = 3_600_000;
    const shared = poissonTimes(rng, 0.2, T);
    const a = merge(poissonTimes(rng, 2, T), shared);
    const b = merge(
      poissonTimes(rng, 2, T),
      shared.map((t) => t + 3 + gaussian(rng)),
    ).sort((x, y) => x - y);
    const r = findCoincidences(
      [
        { id: "a", times: a },
        { id: "b", times: b, offsetMs: 3 },
      ],
      { require: ["a", "b"] },
      5,
    );
    expect(Math.abs(r.net - shared.length)).toBeLessThan(3 * r.netSigma);
    expect(r.netRate).toBeCloseTo(r.net / (r.observationMs / 1000), 9);
    expect(r.status).toBe("ok");
  });

  it("3-fold with anyOf and veto use the empirical accidentals", () => {
    const rng = mulberry32(3);
    const T = 600_000;
    const shared = poissonTimes(rng, 0.5, T);
    const a = merge(poissonTimes(rng, 1, T), shared);
    const b = merge(poissonTimes(rng, 1, T), shared);
    const c = merge(poissonTimes(rng, 1, T), shared);
    const v = poissonTimes(rng, 0.01, T);
    const chans = [
      { id: "a", times: a },
      { id: "b", times: b },
      { id: "c", times: c },
      { id: "v", times: v },
    ];
    const r = findCoincidences(
      chans,
      { require: ["a"], anyOf: { channels: ["b", "c"], min: 2 }, veto: ["v"] },
      1,
    );
    expect(r.accidentalAnalytic).toBeUndefined();
    expect(Math.abs(r.net - shared.length)).toBeLessThan(0.05 * shared.length + 3 * r.netSigma);
  });

  it("validates patterns, windows and ordering", () => {
    const chans = [
      { id: "a", times: [1, 2] },
      { id: "b", times: [1, 2] },
    ];
    expect(() => findCoincidences(chans, { require: [] }, 1)).toThrow(RangeError);
    expect(() => findCoincidences(chans, { require: ["a"] }, 1)).toThrow(RangeError);
    expect(() => findCoincidences(chans, { require: ["a", "a"] }, 1)).toThrow(RangeError);
    expect(() => findCoincidences(chans, { require: ["a", "z"] }, 1)).toThrow(RangeError);
    expect(() =>
      findCoincidences(chans, { require: ["a"], anyOf: { channels: ["b"], min: 2 } }, 1),
    ).toThrow(RangeError);
    expect(() => findCoincidences(chans, { require: ["a", "b"] }, 0)).toThrow(RangeError);
    expect(() =>
      findCoincidences(
        [
          { id: "a", times: [2, 1] },
          { id: "b", times: [1] },
        ],
        { require: ["a", "b"] },
        1,
      ),
    ).toThrow(RangeError);
    const empty = findCoincidences(
      [
        { id: "a", times: [] },
        { id: "b", times: [1] },
      ],
      { require: ["a", "b"] },
      1,
    );
    expect(empty.status).toBe("not-computable");
    expect(empty.netRate).toBe(0);
  });
});

describe("scanWindows", () => {
  it("finds the plateau of true coincidences above the latency jitter", () => {
    const rng = mulberry32(4);
    const T = 3_600_000;
    const shared = poissonTimes(rng, 0.3, T);
    const a = merge(poissonTimes(rng, 1.5, T), shared);
    const b = merge(
      poissonTimes(rng, 1.5, T),
      shared.map((t) => t + 2 * gaussian(rng)),
    );
    const scan = scanWindows(
      [
        { id: "a", times: a },
        { id: "b", times: b },
      ],
      { require: ["a", "b"] },
      [0.5, 1, 2, 4, 8, 12, 16, 24, 32],
      { resolutionMs: 1 },
    );
    expect(scan.results[0]?.halfWindowMs).toBe(1);
    expect(scan.plateauIndex).toBeDefined();
    expect(
      (scan.results[scan.plateauIndex as number] as { halfWindowMs: number }).halfWindowMs,
    ).toBeGreaterThanOrEqual(4);
    expect(Math.abs((scan.plateauNetRate as number) - shared.length / 3600)).toBeLessThan(
      4 * (scan.plateauNetRateSigma as number) + 0.01,
    );
  }, 30_000);

  it("no plateau without true coincidences", () => {
    const rng = mulberry32(6);
    const T = 600_000;
    const scan = scanWindows(
      [
        { id: "a", times: poissonTimes(rng, 1, T) },
        { id: "b", times: poissonTimes(rng, 1, T) },
      ],
      { require: ["a", "b"] },
      [1, 2, 4, 8],
    );
    expect(scan.plateauNetRate === undefined || (scan.plateauNetRate as number) > 0).toBe(true);
  });
});

describe("delayHistogram", () => {
  it("peaks at the latency offset over a flat floor", () => {
    const rng = mulberry32(8);
    const T = 3_600_000;
    const shared = poissonTimes(rng, 0.5, T);
    const ref = merge(poissonTimes(rng, 1, T), shared);
    const other = merge(
      poissonTimes(rng, 1, T),
      shared.map((t) => t + 12 + gaussian(rng)),
    );
    const h = delayHistogram({ id: "a", times: ref }, { id: "b", times: other }, 50, 1);
    expect(h.peakOffsetMs).toBeGreaterThan(11);
    expect(h.peakOffsetMs).toBeLessThan(13);
    expect(h.counts).toHaveLength(100);
    expect(h.pairs).toBeGreaterThan(shared.length * 0.9);
  });

  it("validates arguments; empty channels give no peak", () => {
    expect(() => delayHistogram({ id: "a", times: [] }, { id: "b", times: [] }, 1, 2)).toThrow();
    expect(() =>
      delayHistogram({ id: "a", times: [2, 1] }, { id: "b", times: [] }, 2, 1),
    ).toThrow();
    const h = delayHistogram({ id: "a", times: [0] }, { id: "b", times: [1000] }, 10, 1);
    expect(h.peakOffsetMs).toBeUndefined();
    const even = delayHistogram(
      { id: "a", times: [0, 100], offsetMs: 0 },
      { id: "b", times: [2, 104], offsetMs: 0 },
      10,
      1,
    );
    expect(even.peakOffsetMs).toBeDefined();
  });
});

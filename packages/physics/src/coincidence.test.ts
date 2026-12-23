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
    expect(
      Math.abs((r.accidentalEmpirical as number) - (r.accidentalAnalytic as number)),
    ).toBeLessThan(
      3 * Math.sqrt((r.accidentalAnalytic as number) / 10) +
        3 * (r.accidentalAnalyticSigma as number),
    );
    expect(Math.abs(r.net as number)).toBeLessThan(3 * (r.netSigma as number));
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
    expect(Math.abs((r.net as number) - shared.length)).toBeLessThan(3 * (r.netSigma as number));
    expect(r.netRate).toBeCloseTo((r.net as number) / (r.observationMs / 1000), 9);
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
    expect(Math.abs((r.net as number) - shared.length)).toBeLessThan(3 * (r.netSigma as number));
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
    expect(empty.netRate).toBeUndefined();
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

  it("no plateau without true coincidences, whatever the seed", () => {
    const T = 1_200_000;
    let plateaus = 0;
    for (let seed = 100; seed < 150; seed++) {
      const rng = mulberry32(seed);
      const scan = scanWindows(
        [
          { id: "a", times: poissonTimes(rng, 2.4, T).map(Math.round) },
          { id: "b", times: poissonTimes(rng, 2.4, T).map(Math.round) },
        ],
        { require: ["a", "b"] },
        [1, 2, 4, 8, 16, 32],
      );
      if (scan.plateauIndex !== undefined) plateaus++;
    }
    expect(plateaus).toBeLessThanOrEqual(2);
  }, 30_000);
});

/** Data without the effect must show none (physics review, 2026-12-22). */
describe("nulls: no coincidence where there is none", () => {
  const T = 6 * 3_600_000;
  const z = (r: { net?: number; netSigma?: number }): number =>
    (r.net as number) / (r.netSigma as number);
  const pair = (a: readonly number[], b: readonly number[]): EventChannel[] => [
    { id: "a", times: a },
    { id: "b", times: b },
  ];

  it("timestamps rounded to the millisecond", () => {
    const rng = mulberry32(11);
    const a = poissonTimes(rng, 2.4, T).map(Math.round);
    const b = poissonTimes(rng, 2.4, T).map(Math.round);
    for (const tau of [1, 1.5, 2, 8, 32]) {
      const r = findCoincidences(pair(a, b), { require: ["a", "b"] }, tau);
      expect(r.accidentalMethod).toBe("analytic");
      expect(Math.abs(z(r))).toBeLessThan(3);
    }
    // A fractional offset moves the window over the grid: 2 or 3 steps fit, never "2τ".
    const moved = pair(a, b).map((c) => (c.id === "b" ? { ...c, offsetMs: 0.4 } : c));
    expect(Math.abs(z(findCoincidences(moved, { require: ["a", "b"] }, 1)))).toBeLessThan(3);
  });

  it("a pause of both devices is not observation time", () => {
    for (const off of [1, 4]) {
      const rng = mulberry32(21 + off);
      const from = 3_600_000;
      const cut = (ts: number[]): number[] =>
        ts.map(Math.round).filter((t) => t < from || t > from + off * 3_600_000);
      const chans = pair(cut(poissonTimes(rng, 2.4, T)), cut(poissonTimes(rng, 2.4, T)));
      const r = findCoincidences(chans, { require: ["a", "b"] }, 32);
      expect(Math.abs(r.observationMs - (T - off * 3_600_000))).toBeLessThan(10_000);
      expect(Math.abs(z(r))).toBeLessThan(3);
      const given = findCoincidences(chans, { require: ["a", "b"] }, 32, {
        intervals: [
          { start: 0, end: from },
          { start: from + off * 3_600_000, end: T },
        ],
      });
      expect(Math.abs(z(given))).toBeLessThan(3);
    }
  });

  it("frequent short pauses of both devices give no plateau, and nothing else does", () => {
    const T = 6 * 3_600_000;
    const windows = [1, 2, 4, 8, 16, 32];
    let noPauses = 0;
    let missed = 0;
    let lost = 0;
    const runs = 12;
    for (let seed = 1; seed <= runs; seed++) {
      const rng = mulberry32(seed);
      const pair = (x: readonly number[], y: readonly number[]): EventChannel[] => [
        { id: "a", times: x },
        { id: "b", times: y },
      ];
      const a = poissonTimes(rng, 2.4, T);
      const b = poissonTimes(rng, 2.4, T);
      if (scanWindows(pair(a, b), { require: ["a", "b"] }, windows).sharedPauses) noPauses++;
      // 10 s off at random, about every 200 s.
      const off = poissonTimes(rng, 1 / 200, T);
      const on = (t: number): boolean => !off.some((s) => t >= s && t < s + 10_000);
      const cut = scanWindows(pair(a.filter(on), b.filter(on)), { require: ["a", "b"] }, windows);
      if (cut.sharedPauses === undefined) missed++;
      else expect(cut.plateauIndex).toBeUndefined();
      const muons = poissonTimes(rng, 0.2, T);
      const real = scanWindows(
        pair(merge(a, muons), merge(b, muons)),
        { require: ["a", "b"] },
        windows,
      );
      if (real.plateauIndex === undefined) lost++;
    }
    expect({ noPauses, missed, lost }).toEqual({ noPauses: 0, missed: 0, lost: 0 });
    // 15 s alone; several times that when every suite of the workspace runs at once.
  }, 240_000);

  it("rates that drift together fall back to the measured accidentals", () => {
    const rng = mulberry32(5);
    const drift = (ts: number[]): number[] => ts.filter((t) => rng() < (t < T / 2 ? 0.1 : 1));
    const chans = pair(drift(poissonTimes(rng, 5, T)), drift(poissonTimes(rng, 5, T)));
    const r = findCoincidences(chans, { require: ["a", "b"] }, 20);
    expect(r.accidentalMethod).toBe("empirical");
    expect(Math.abs(z(r))).toBeLessThan(3.5);
  });

  it("a real pair with a random third is not a triple", () => {
    const rng = mulberry32(31);
    const both = poissonTimes(rng, 0.5, 2 * T).map(Math.round);
    const own = (): number[] => poissonTimes(rng, 2, 2 * T).map(Math.round);
    const chans = [
      { id: "a", times: merge(own(), both) },
      { id: "b", times: merge(own(), both) },
      { id: "c", times: own() },
    ];
    for (const tau of [4, 8, 32])
      // Whichever channel is the reference: the real pair may lie among the others.
      for (const require of [
        ["a", "b", "c"],
        ["c", "a", "b"],
      ]) {
        const r = findCoincidences(chans, { require }, tau);
        expect(r.observed).toBeGreaterThan(200);
        expect(Math.abs(z(r))).toBeLessThan(3);
        expect(Math.abs(r.observed - (r.accidental as number))).toBeLessThan(
          3 * Math.hypot(Math.sqrt(r.observed), r.accidentalSigma as number),
        );
      }
  });

  it("real triples among real pairs are recovered at every window", () => {
    const rng = mulberry32(32);
    const ts = (rate: number): number[] => poissonTimes(rng, rate, 2 * T).map(Math.round);
    const all = ts(0.1);
    const ab = ts(0.4);
    const chans = [
      { id: "a", times: merge(merge(ts(2), ab), all) },
      { id: "b", times: merge(merge(ts(2), ab), all) },
      { id: "c", times: merge(ts(2), all) },
    ];
    for (const tau of [2, 8, 32]) {
      const r = findCoincidences(chans, { require: ["a", "b", "c"] }, tau);
      expect(Math.abs((r.net as number) - all.length)).toBeLessThan(3 * (r.netSigma as number));
    }
  });

  it("no latency offset is proposed from a floor", () => {
    for (let seed = 200; seed < 230; seed++) {
      const rng = mulberry32(seed);
      const [a, b] = pair(
        poissonTimes(rng, 2.4, T).map(Math.round),
        poissonTimes(rng, 2.4, T).map(Math.round),
      ) as [EventChannel, EventChannel];
      expect(delayHistogram(a, b, 100, 1).peakOffsetMs).toBeUndefined();
    }
  }, 30_000);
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
    expect(even.pairs).toBe(2);
    // Two pairs are not a peak.
    expect(even.peakOffsetMs).toBeUndefined();
  });
});

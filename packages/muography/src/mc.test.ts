import { describe, expect, it } from "vitest";
import { pairwiseAccidentalRate, timeOffsetAccidentals } from "./accidentals.js";
import { buildEvents, DEFAULT_RECONSTRUCTION, tallyEvents } from "./events.js";
import { foldOpenSky } from "./expected.js";
import { IntegralFluxTable, USFQ_SITE } from "./flux.js";
import { plannedMuograph } from "./geometry.js";
import { blockTarget, SeededRandom, simulateTelescope } from "./mc.js";

const table = new IntegralFluxTable(USFQ_SITE);

describe("seeded random", () => {
  it("is deterministic with a uniform mean of 1/2", () => {
    const a = new SeededRandom(42);
    const b = new SeededRandom(42);
    let s = 0;
    for (let i = 0; i < 10000; i++) {
      const u = a.uniform();
      expect(u).toBe(b.uniform());
      s += u;
    }
    expect(s / 10000).toBeCloseTo(0.5, 1);
    const n = Array.from({ length: 20000 }, () => a.normal());
    const m = n.reduce((x, y) => x + y, 0) / n.length;
    expect(Math.abs(m)).toBeLessThan(0.03);
    expect(a.exponential(2)).toBeGreaterThan(0);
  });
});

describe("hit-level Monte Carlo (FR13)", () => {
  it("open sky: geometric tracks per bin match the acceptance-folded expectation (independent path)", () => {
    const g = plannedMuograph({ zenithDeg: 30, azimuthDeg: 45 });
    const r = simulateTelescope({ geometry: g, table, durationS: 2 * 3600 }, new SeededRandom(11));
    const exp = foldOpenSky(g, table).bins.map((b) => b.rate * 2 * 3600);
    const total = r.truth.geometricBins.reduce((a, b) => a + b, 0);
    const expTotal = exp.reduce((a, b) => a + b, 0);
    expect(Math.abs(total - expTotal)).toBeLessThan(4 * Math.sqrt(expTotal));
    // Central bin.
    expect(Math.abs(r.truth.geometricBins[40]! - exp[40]!)).toBeLessThan(4 * Math.sqrt(exp[40]!));
    // Perfect detector: every geometric track is reconstructed in its true bin.
    const t = tallyEvents(g, buildEvents(g, r.hits));
    expect(t.track).toBe(total);
    expect(t.binCounts).toEqual(r.truth.geometricBins);
  });

  it("target absorbs; efficiencies, crosstalk, noise and truth tracks behave", () => {
    const g = plannedMuograph();
    const r = simulateTelescope(
      {
        geometry: g,
        table,
        durationS: 600,
        target: blockTarget([-1, 1], [-1, 1], 2000, 0),
        efficiencies: new Array<number>(20).fill(0.9),
        crosstalk: 0.1,
        noiseRateHz: 5,
        keepTruthTracks: true,
        startUs: 1e9,
      },
      new SeededRandom(5),
    );
    expect(r.truth.absorbed).toBeGreaterThan(0);
    expect(r.truth.noiseHits).toBeGreaterThan(0);
    expect(r.truth.tracks!.length).toBe(r.truth.geometricBins.reduce((a, b) => a + b, 0));
    expect(r.hits[0]!.tUs).toBeGreaterThanOrEqual(1e9);
    const t = tallyEvents(g, buildEvents(g, r.hits));
    const surviving = r.truth.survivingBins.reduce((a, b) => a + b, 0);
    // Efficiency 0.9⁴ ≈ 0.656 of the surviving tracks (minus crosstalk and noise losses).
    expect(t.track / surviving).toBeGreaterThan(0.55);
    expect(t.track / surviving).toBeLessThan(0.7);
    const constant = simulateTelescope(
      { geometry: g, table, durationS: 60, target: 100 },
      new SeededRandom(1),
    );
    expect(constant.truth.absorbed).toBeGreaterThan(0);
  });

  it("accidentals: time-offset estimate agrees with the per-plane stream estimate; pairwise is ≈ 2× above", async () => {
    const { streamAccidentalRate, streamCounts } = await import("./accidentals.js");
    const g = plannedMuograph();
    const cfg = { ...DEFAULT_RECONSTRUCTION, windowUs: 4 };
    const seconds = 3;
    const r = simulateTelescope(
      { geometry: g, table, durationS: seconds, noiseRateHz: 2000, resolutionUs: 0 },
      new SeededRandom(9),
    );
    const ev = tallyEvents(g, buildEvents(g, r.hits, cfg));
    const pair = pairwiseAccidentalRate(
      cfg.windowUs,
      ev.stationSingles[0]!,
      ev.stationSingles[1]!,
      seconds,
    );
    const stream = streamAccidentalRate(cfg.windowUs, streamCounts(g, r.hits), seconds);
    const off = timeOffsetAccidentals(g, r.hits, cfg, [1000, 3000, 8000, 21000]);
    const predicted = stream.rate * seconds;
    expect(off.perRun).toBeGreaterThan(0);
    expect(Math.abs(off.perRun - predicted)).toBeLessThan(0.3 * predicted + 3 * off.perRunError);
    expect(pair.rate / stream.rate).toBeGreaterThan(1.5);
    expect(() => timeOffsetAccidentals(g, r.hits, cfg, [5])).toThrow(/≫/);
    expect(() => pairwiseAccidentalRate(1, 1, 1, 0)).toThrow();
  });
});

describe("stream accidentals", () => {
  it("a clock of whole microseconds widens the window: the estimate follows the time-offset method", async () => {
    const { streamAccidentalRate, streamCounts } = await import("./accidentals.js");
    const g = plannedMuograph();
    const cfg = DEFAULT_RECONSTRUCTION; // 1 µs
    const seconds = 20;
    const r = simulateTelescope(
      { geometry: g, table, durationS: seconds, noiseRateHz: 3000, resolutionUs: 1 },
      new SeededRandom(17),
    );
    const counts = streamCounts(g, r.hits);
    const off = timeOffsetAccidentals(g, r.hits, cfg, [1000, 2000, 3000, 5000, 8000, 13000]);
    const ticks = streamAccidentalRate(cfg.windowUs, counts, seconds, 1).rate * seconds;
    const continuous = streamAccidentalRate(cfg.windowUs, counts, seconds).rate * seconds;
    expect(ticks / continuous).toBeGreaterThan(3.4); // → (2⁴ − 1⁴)/(4·1³) = 3.75 at low rates
    expect(Math.abs(off.perRun - ticks)).toBeLessThan(0.3 * ticks + 3 * off.perRunError);
    expect(off.perRun).toBeGreaterThan(2 * continuous);
    // A fine clock is the continuous case again.
    expect(
      (streamAccidentalRate(1, counts, seconds, 1e-4).rate * seconds) / continuous,
    ).toBeCloseTo(1, 1);
    expect(pairwiseAccidentalRate(1, 100, 100, 1, 1).rate).toBeCloseTo(3e-6 * 1e4, 12);
  });

  it("no counts leave an uncertainty, and no offsets no estimate", () => {
    const g = plannedMuograph();
    const none = pairwiseAccidentalRate(1, 0, 0, 10);
    expect(none.rate).toBe(0);
    expect(none.error).toBeGreaterThan(0);
    expect(timeOffsetAccidentals(g, [], DEFAULT_RECONSTRUCTION, [1000]).perRunError).toBe(1);
    expect(() => timeOffsetAccidentals(g, [], DEFAULT_RECONSTRUCTION, [])).toThrow(/offset/);
    expect(() =>
      buildEvents(g, [
        { channel: 0, tUs: 5, amplitude: 1 },
        { channel: 1, tUs: 4, amplitude: 1 },
      ]),
    ).toThrow(/sorted/);
  });

  it("n-fold form: 4 equal small rates → 4τ³R⁴; half of the pairwise-of-pairs estimate", async () => {
    const { streamAccidentalRate, streamCounts } = await import("./accidentals.js");
    const r = streamAccidentalRate(1, [1000, 1000, 1000, 1000], 1);
    expect(r.rate / (4 * 1e-18 * 1e12)).toBeCloseTo(1, 2);
    const stationSingles = 2 * 1e-6 * 1000 * 1000;
    const pair = pairwiseAccidentalRate(1, stationSingles, stationSingles, 1).rate;
    expect(r.rate / pair).toBeCloseTo(0.5, 2);
    expect(() => streamAccidentalRate(1, [1], 0)).toThrow();
    const g = plannedMuograph();
    expect(
      streamCounts(g, [
        { channel: 0, tUs: 0, amplitude: 1 },
        { channel: 15, tUs: 0, amplitude: 1 },
        { channel: 99, tUs: 0, amplitude: 1 },
      ]),
    ).toEqual([1, 0, 0, 1]);
  });
});

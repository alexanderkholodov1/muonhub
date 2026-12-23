import { describe, expect, it } from "vitest";
import { cascadeGain, bandPassSections, highPass, lowPass, BiquadCascade } from "./biquad.js";
import {
  ChannelProcessor,
  FrameProcessor,
  computeFrameFeatures,
  emptyChannelOutput,
  emptyFrameOutput,
} from "./features.js";
import { SEISMIC_FEATURE_RECIPE, withinTolerance } from "./recipe.js";
import { synthetic } from "./test-helpers.js";
import { verifyFeatures } from "./verify.js";

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const frames = (v: number[]) => v.map((x) => [x]);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe("band-pass", () => {
  const sections = bandPassSections(1, 10, 100);
  it("passes 5 Hz and rejects 0.1 Hz and 40 Hz", () => {
    expect(Math.abs(cascadeGain(sections, 5, 100) - 1)).toBeLessThan(0.05);
    expect(cascadeGain(sections, 0.1, 100)).toBeLessThan(0.05);
    expect(cascadeGain(sections, 40, 100)).toBeLessThan(0.05);
  });
  it("has −3 dB at each Butterworth corner", () => {
    expect(cascadeGain([lowPass(10, 100)], 10, 100)).toBeCloseTo(Math.SQRT1_2, 10);
    expect(cascadeGain([highPass(1, 100)], 1, 100)).toBeCloseTo(Math.SQRT1_2, 10);
  });
  it("filters a sine to its gain in the time domain", () => {
    const f = new BiquadCascade(sections);
    let ss = 0;
    for (let i = 0; i < 6000; i++) {
      const y = f.step(Math.sin((2 * Math.PI * 5 * i) / 100));
      if (i >= 1000) ss += y * y;
    }
    expect(Math.sqrt(ss / 5000)).toBeCloseTo(Math.SQRT1_2 * cascadeGain(sections, 5, 100), 3);
    f.reset();
    expect(f.step(0)).toBe(0);
  });
  it("rejects impossible designs", () => {
    expect(() => lowPass(60, 100)).toThrow(RangeError);
    expect(() => highPass(0, 100)).toThrow(RangeError);
    expect(() => bandPassSections(10, 1, 100)).toThrow(RangeError);
    expect(() => new ChannelProcessor(0, 15)).toThrow(RangeError);
  });
});

describe("per-minute features", () => {
  it("match closed forms for a constant and a sine", () => {
    const n = 18_000;
    const times = Array.from({ length: n }, (_, i) => T0 + i * 10);
    const constant = computeFrameFeatures(times, frames(times.map(() => 7)), [0], 100);
    expect(constant.minutes).toHaveLength(3);
    const c = constant.minutes[0]?.channels[0];
    expect(c).toMatchObject({
      samples: 6000,
      mean: 7,
      rms: 0,
      peak: 0,
      min: 7,
      max: 7,
      warmup: true,
    });
    const sine = computeFrameFeatures(
      times,
      frames(times.map((_, i) => 100 + 4 * Math.sin((2 * Math.PI * 2 * i) / 100))),
      [0],
      100,
    );
    const s = sine.minutes[1]?.channels[0];
    expect(s?.mean).toBeCloseTo(100, 9);
    expect(s?.rms).toBeCloseTo(4 / Math.SQRT2, 9);
    // The crest falls between samples: the sampled peak is 4·cos(π/50).
    expect(s?.peak).toBeCloseTo(4 * Math.cos(Math.PI / 50), 9);
    expect(s?.warmup).toBe(false);
    // 2 Hz is in the passband: band RMS ≈ gain(2 Hz) · 4/√2.
    expect(s?.bandRms).toBeCloseTo(
      (cascadeGain(bandPassSections(1, 10, 100), 2, 100) * 4) / Math.SQRT2,
      2,
    );
    expect(s?.triggers).toBe(0);
  });

  it("marks warm-up minutes and leaves band values absent, never 0", () => {
    const { times, values } = synthetic({ start: T0, seconds: 180 });
    const out = computeFrameFeatures(times, frames(values), [0], 100);
    const first = out.minutes[0]?.channels[0];
    expect(first?.warmup).toBe(true);
    expect(first).not.toHaveProperty("bandRms");
    expect(first).not.toHaveProperty("triggers");
    expect(out.minutes[1]?.channels[0]?.warmup).toBe(false);
    expect(out.minutes[1]?.channels[0]?.bandRms).toBeGreaterThan(0);
  });

  it("discards partial, gapped and off-rate minutes with their reason, and records gaps", () => {
    const a = synthetic({ start: T0 + 30_000, seconds: 150 });
    const b = synthetic({ start: T0 + 185_000, seconds: 115 });
    const times = [...a.times, ...b.times];
    const values = [...a.values, ...b.values];
    const out = computeFrameFeatures(times, frames(values), [0], 100);
    expect(out.minutes.map((m) => m.ts)).toEqual([T0 + 60_000, T0 + 120_000, T0 + 240_000]);
    expect(out.discarded.map((d) => [d.ts, d.reason])).toEqual([
      [T0, "partial"],
      [T0 + 180_000, "gap"],
    ]);
    expect(out.gaps).toEqual([
      { channel: 0, fromTs: T0 + 179_990, toTs: T0 + 185_000, cause: "gap" },
    ]);
    // Session end exactly at a minute edge keeps the last minute complete.
    expect(out.discarded.some((d) => d.ts === T0 + 240_000)).toBe(false);

    const slow = Array.from({ length: 3 * 5994 }, (_, i) => T0 + i * (60_000 / 5994));
    const off = computeFrameFeatures(slow, frames(slow.map(() => 1)), [0], 100);
    expect(off.discarded.map((d) => d.reason)).toContain("rate");
    const tolerant = Array.from({ length: 6001 }, (_, i) => T0 + i * (60_000 / 6001));
    expect(
      computeFrameFeatures(tolerant, frames(tolerant.map(() => 1)), [0], 100).minutes,
    ).toHaveLength(1);
  });

  it("reports a backward time step as a gap of cause time-step", () => {
    const p = new ChannelProcessor(2, 100);
    const out = emptyChannelOutput();
    p.push(T0 + 1000, 1, out);
    p.push(T0 + 500, 1, out);
    p.finish(out);
    p.finish(out);
    expect(out.gaps[0]).toMatchObject({ channel: 2, cause: "time-step" });
    expect(out.discarded.map((d) => d.reason)).toEqual(["partial", "time-step"]);
    expect(() => p.push(Number.NaN, 1, out)).toThrow(RangeError);
  });
});

describe("STA/LTA catalogue", () => {
  const bursts = [
    { at: T0 + 75_000, amplitude: 40 },
    { at: T0 + 150_000, amplitude: 25 },
    { at: T0 + 230_500, amplitude: 60 },
  ];
  const rec = synthetic({ start: T0, seconds: 300, bursts, offset: 2000, sigma: 2, seed: 3 });
  const out = computeFrameFeatures(rec.times, frames(rec.values), [0], 100);

  it("finds every planted event with onset within 0.5 s and nothing else", () => {
    expect(out.events).toHaveLength(3);
    out.events.forEach((e, i) => {
      expect(Math.abs(e.onsetTs - (bursts[i]?.at as number))).toBeLessThanOrEqual(500);
      expect(e.durationMs).toBeGreaterThan(0);
      expect(e.peak).toBeGreaterThan(5);
      expect(e.maxRatio).toBeGreaterThanOrEqual(SEISMIC_FEATURE_RECIPE.triggerOn);
      expect(e.truncated).toBe(false);
    });
    // Each event counts in the minute of its onset.
    const triggers = out.minutes.map((m) => m.channels[0]?.triggers);
    expect(triggers).toEqual([undefined, 1, 1, 1, 0]);
  });

  it("never triggers in warm-up", () => {
    const early = synthetic({
      start: T0,
      seconds: 120,
      bursts: [{ at: T0 + 10_000, amplitude: 80 }],
      seed: 4,
    });
    const o = computeFrameFeatures(early.times, frames(early.values), [0], 100);
    expect(o.events).toHaveLength(0);
  });

  it("truncates an event still open at a segment end or after the maximum duration", () => {
    const long = synthetic({
      start: T0,
      seconds: 100,
      bursts: [{ at: T0 + 95_000, amplitude: 50, decayS: 100 }],
      seed: 5,
    });
    const o = computeFrameFeatures(long.times, frames(long.values), [0], 100);
    expect(o.events[0]?.truncated).toBe(true);
    const short = { ...SEISMIC_FEATURE_RECIPE, maxEventS: 0.5 };
    const o2 = computeFrameFeatures(long.times, frames(long.values), [0], 100, short);
    expect(o2.events[0]?.truncated).toBe(true);
    expect(o2.events[0]?.durationMs).toBeLessThanOrEqual(510);
  });
});

describe("reproducibility", () => {
  it("streaming in chunks and recomputing a segment from its start agree exactly", () => {
    const n = 3;
    const recs = [0, 1, 2].map((c) =>
      synthetic({
        start: T0,
        seconds: 240,
        seed: 10 + c,
        bursts: [{ at: T0 + 100_000, amplitude: 30 }],
      }),
    );
    const times = recs[0]?.times as number[];
    const fr = times.map((_, i) => recs.map((r) => r.values[i] as number));
    const p = new FrameProcessor([0, 1, 2], 100);
    const streamed = emptyFrameOutput();
    for (let i = 0; i < times.length; i++) p.push(times[i] as number, fr[i] as number[], streamed);
    p.finish(streamed);
    const batch = computeFrameFeatures(times, fr, [0, 1, 2], 100);
    expect(streamed).toEqual(batch);
    expect(batch.minutes).toHaveLength(4);
    expect(batch.minutes[0]?.channels).toHaveLength(n);
    const report = verifyFeatures(streamed.minutes, batch.minutes);
    expect(report).toMatchObject({ ok: true, compared: 4, mismatches: [] });

    const tampered = clone(batch.minutes);
    (tampered[2]?.channels[1] as { rms: number }).rms *= 1 + 1e-6;
    (tampered[2]?.channels[1] as { warmup: boolean }).warmup = true;
    const bad = verifyFeatures(tampered, batch.minutes);
    expect(bad.ok).toBe(false);
    expect(bad.mismatches.map((m) => m.field).sort()).toEqual(["rms", "warmup"]);
    // Nothing compared, or minutes never stored, is not a verification.
    expect(verifyFeatures([], batch.minutes)).toMatchObject({ ok: false, compared: 0 });
    expect(verifyFeatures(batch.minutes.slice(1), batch.minutes).ok).toBe(false);
    const missing = verifyFeatures(batch.minutes, batch.minutes.slice(1));
    expect(missing.missingRecomputed).toEqual([T0]);
    expect(verifyFeatures(batch.minutes.slice(1), batch.minutes).missingStored).toEqual([T0]);
    const noChannel = clone(batch.minutes);
    (noChannel[1] as { channels: unknown[] }).channels = [
      { ...noChannel[1]?.channels[0], channel: 9 },
    ];
    expect(verifyFeatures(noChannel, batch.minutes).mismatches[0]?.field).toBe("channel");
    const noBand = clone(batch.minutes);
    delete (noBand[1]?.channels[0] as { bandRms?: number }).bandRms;
    expect(verifyFeatures(noBand, batch.minutes).mismatches[0]?.field).toBe("bandRms");
  });

  it("tolerance compares integers exactly and floats relatively", () => {
    expect(withinTolerance(3, 3)).toBe(true);
    expect(withinTolerance(3, 4)).toBe(false);
    expect(withinTolerance(1.5, 1.5 * (1 + 1e-12))).toBe(true);
    expect(withinTolerance(1.5, 1.5 * (1 + 1e-6))).toBe(false);
    expect(withinTolerance(1e-12, 2e-12)).toBe(true);
  });

  it("frames must carry every channel", () => {
    const p = new FrameProcessor([0, 1], 100);
    expect(() => p.push(T0, [1], emptyFrameOutput())).toThrow(RangeError);
    expect(() => new FrameProcessor([], 100)).toThrow(RangeError);
    expect(() => computeFrameFeatures([1], [], [0], 100)).toThrow(RangeError);
  });
});

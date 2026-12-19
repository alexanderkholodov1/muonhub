import { describe, expect, it } from "vitest";
import {
  SEISMOMETER_SYNTHETIC_COMMENT,
  createVirtualSeismometer,
  renderSeismometerLine,
  seismometerFrames,
  seismometerGroundTruth,
  seismometerLines,
  seismometerPreset,
} from "./seismometer.js";

const T0 = Date.UTC(2026, 0, 1);

describe("virtual seismometer", () => {
  it("produces 3-channel integer frames at the declared rate, reproducibly", () => {
    const cfg = { seed: 1, startMs: T0, durationS: 10 };
    const a = [...seismometerFrames(cfg)];
    expect(a).toHaveLength(1000);
    expect(a[1]?.hostMs).toBe(T0 + 10);
    expect(a.every((f) => f.values.every(Number.isInteger))).toBe(true);
    expect([...seismometerFrames(cfg)]).toEqual(a);
    expect([...seismometerFrames({ ...cfg, seed: 2 })]).not.toEqual(a);
    const mean = a.reduce((s, f) => s + f.values[0], 0) / a.length;
    expect(Math.abs(mean - 2048)).toBeLessThan(5);
    expect(() => [...seismometerFrames({ ...cfg, durationS: 0 })]).toThrow(RangeError);
  });

  it("plants events, gaps, a tilt step and a wrapping, drifting device counter", () => {
    const cfg = {
      seed: 3,
      startMs: T0,
      durationS: 60,
      events: [{ atMs: T0 + 20_000, amplitude: 200 }],
      gaps: [{ fromMs: T0 + 30_000, toMs: T0 + 31_000 }],
      tiltStep: { atMs: T0 + 50_000, channel: 1 as const, counts: 500 },
      deviceStartMs: 2 ** 32 - 5_000,
      clockDriftPpm: 100,
    };
    const frames = [...seismometerFrames(cfg)];
    expect(frames).toHaveLength(6000 - 100);
    const peak = (from: number, to: number) =>
      Math.max(
        ...frames
          .filter((f) => f.hostMs >= from && f.hostMs < to)
          .map((f) => Math.abs(f.values[0] - 2048)),
      );
    expect(peak(T0 + 20_000, T0 + 21_000)).toBeGreaterThan(100);
    expect(peak(T0 + 10_000, T0 + 19_000)).toBeLessThan(40);
    expect(frames.some((f) => f.hostMs >= T0 + 30_000 && f.hostMs < T0 + 31_000)).toBe(false);
    const n = (from: number, to: number) => {
      const s = frames.filter((f) => f.hostMs >= from && f.hostMs < to);
      return s.reduce((acc, f) => acc + f.values[1], 0) / s.length;
    };
    expect(n(T0 + 51_000, T0 + 59_000) - n(T0 + 40_000, T0 + 48_000)).toBeGreaterThan(450);
    expect(frames[0]?.deviceMs).toBe(2 ** 32 - 5_000);
    expect(frames[600]?.deviceMs).toBe(1_000 + 0); // wrapped after 5 s; drift adds 0.6 ms → floor
    const truth = seismometerGroundTruth(cfg);
    expect(truth).toMatchObject({ rateHz: 100, frames: 5900, synthetic: true });
    expect(truth.events).toHaveLength(1);
  });

  it("renders the assumed line format and a line source the agent can read", async () => {
    const cfg = { seed: 4, startMs: T0, durationS: 1 };
    const lines = [...seismometerLines(cfg)];
    expect(lines[0]?.text).toBe(SEISMOMETER_SYNTHETIC_COMMENT);
    expect(lines[2]?.text).toMatch(/^\d+ -?\d+ -?\d+ -?\d+$/);
    expect(renderSeismometerLine({ hostMs: 0, deviceMs: 12, values: [1, -2, 3] })).toBe(
      "12 1 -2 3",
    );
    const src = createVirtualSeismometer({ config: cfg, chunkMs: 250 });
    let text = "";
    let chunks = 0;
    for await (const c of src) {
      text += String.fromCharCode(...c.bytes);
      chunks += 1;
    }
    expect(src.synthetic).toBe(true);
    expect(chunks).toBe(4);
    expect(text.split("\r\n").filter((l) => l !== "")).toHaveLength(102);
    await src.close();
  });

  it("paces lines against a clock and stops when closed", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const src = createVirtualSeismometer({
      config: { seed: 5, startMs: T0, durationS: 2 },
      chunkMs: 500,
      pacing: {
        speed: 2,
        nowMs: () => now,
        sleep: async (ms) => {
          sleeps.push(ms);
          now += ms;
        },
      },
    });
    let n = 0;
    for await (const chunk of src) {
      expect(chunk.bytes.length).toBeGreaterThan(0);
      n += 1;
      if (n === 2) await src.close();
    }
    expect(n).toBe(2);
    expect(sleeps.length).toBeGreaterThan(0);
  });

  it("offers presets with ground truth", () => {
    expect(seismometerPreset("quiet").events).toBeUndefined();
    expect(seismometerPreset("events").events).toHaveLength(4);
    const d = seismometerPreset("disruptions", T0, 7);
    expect(d.gaps).toHaveLength(1);
    expect(d.tiltStep?.channel).toBe(1);
  });
});

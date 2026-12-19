/**
 * Known-answer validation with the simulator (spec 0095 CA2; B-M3-05): the toolkit must recover
 * what was planted — coincidences between stacked devices (count, window plateau, latency offset)
 * and a Forbush-like dip — within declared tolerances. Synthetic data only.
 */
import { describe, expect, it } from "vitest";
import { hostTimeFor, preset, simulate, type SimulationResult } from "@muonhub/simulator";
import { alignSeries, type MinuteCounts } from "./align.js";
import { delayHistogram, scanWindows, type EventChannel } from "./coincidence.js";
import { chiSquareCompatibility } from "./compare.js";
import { normalizeSeries } from "./normalize.js";

const HOUR = 3_600_000;

/** Host reception times of the delivered lines of device `i`, ascending (what software sees). */
function hostTimes(sim: SimulationResult, i: number): number[] {
  const d = sim.devices[i];
  if (d === undefined) throw new Error("no device");
  return d.recorded
    .filter((e) => e.delivered)
    .map((e) => hostTimeFor(e.trueMs, d.config, d.renderRng))
    .sort((a, b) => a - b);
}

/** True coincidences: group ids recorded, delivered and non-noise in BOTH devices. */
function plantedPairs(sim: SimulationResult): number {
  const ids = (i: number): Set<number> =>
    new Set(
      (sim.devices[i]?.recorded ?? []).filter((e) => e.delivered && !e.noise).map((e) => e.groupId),
    );
  const a = ids(0);
  let n = 0;
  for (const g of ids(1)) if (a.has(g)) n++;
  return n;
}

describe("B-M3-05 known-answer validation", () => {
  it("recovers planted coincidences, the latency offset and the window plateau", () => {
    const base = preset("stacked-pair", { durationMs: 2 * HOUR, seed: 7 });
    const cfg = {
      ...base,
      devices: base.devices.map((d, i) =>
        i === 1
          ? { ...d, hostLatency: { meanMs: 15, jitterMs: 1.5 } }
          : { ...d, hostLatency: { meanMs: 3, jitterMs: 1.5 } },
      ),
    };
    const sim = simulate(cfg);
    const a: EventChannel = { id: "upper", times: hostTimes(sim, 0) };
    const b0: EventChannel = { id: "lower", times: hostTimes(sim, 1) };
    const truth = plantedPairs(sim);
    expect(truth).toBeGreaterThan(1000);

    // 1. The delay histogram finds the relative latency (15 − 3 = 12 ms) within 2 ms.
    const h = delayHistogram(a, b0, 100, 1);
    expect(Math.abs((h.peakOffsetMs as number) - 12)).toBeLessThan(2);

    // 2. With that offset applied, the window scan has a plateau whose net count is the truth.
    const b: EventChannel = { ...b0, offsetMs: h.peakOffsetMs as number };
    const scan = scanWindows(
      [a, b],
      { require: ["upper", "lower"] },
      [1, 2, 4, 6, 8, 12, 16, 24, 32],
      {
        resolutionMs: 1,
      },
    );
    expect(scan.plateauIndex).toBeDefined();
    const at = scan.results[scan.plateauIndex as number];
    expect(at?.halfWindowMs).toBeGreaterThanOrEqual(4);
    const best = scan.results.find((r) => r.halfWindowMs === 8);
    expect(best).toBeDefined();
    expect(Math.abs((best?.net as number) - truth)).toBeLessThan(3 * (best?.netSigma as number));
  }, 60_000);

  it("recovers a planted Forbush-like dip as a common-mode change that the ratio does not show", () => {
    const start = Date.UTC(2026, 0, 10);
    const base = preset("forbush", { durationMs: 12 * HOUR, seed: 3, startMs: start });
    const dev = base.devices[0];
    if (dev === undefined) throw new Error("preset without device");
    const fast = { ...dev, rate: { kind: "totalTriggerRate" as const, ratePerS: 10 } };
    const cfg = {
      ...base,
      betaPercentPerHpa: 0,
      forbush: [{ onsetMs: start + 6 * HOUR, depthPercent: 8, recoveryHours: 24 }],
      devices: [
        { ...fast, id: "a" },
        { ...fast, id: "b", rate: { kind: "totalTriggerRate" as const, ratePerS: 5 } },
      ],
    };
    const sim = simulate(cfg);
    const minutes = (i: number): MinuteCounts[] =>
      (sim.devices[i]?.intervals ?? [])
        .filter((m) => m.complete)
        .map((m) => ({ ts: m.minuteStartMs, n: m.n, liveMs: m.liveMs }));
    const aligned = alignSeries([minutes(0), minutes(1)], {
      fromTs: start,
      toTs: start + 12 * HOUR,
      binMs: 3 * HOUR,
    });
    const rel = normalizeSeries(aligned.values[0] ?? [], "rate");
    const r = (i: number): number => rel.points[i]?.value as number;
    // Bins: [0,3) [3,6) before onset; [6,9) right after. Planted mean depth over 0–3 h after onset:
    // 8 % · mean(e^(−t/24 h)) ≈ 7.52 % (noise triggers of the preset dilute it slightly).
    const before = (r(0) + r(1)) / 2;
    const depth = 100 * (1 - r(2) / before);
    const noise = dev.noiseTriggers?.ratePerS ?? 0;
    const signal = 10 - noise;
    const planted = ((8 * 24) / 3) * (1 - Math.exp(-3 / 24)) * (signal / 10);
    expect(Math.abs(depth - planted)).toBeLessThan(1);
    // The two devices see the same dip: the χ² of their shapes stays compatible.
    const other = normalizeSeries(aligned.values[1] ?? [], "rate");
    expect(chiSquareCompatibility(rel.points, other.points).pValue).toBeGreaterThan(0.001);
  }, 60_000);
});

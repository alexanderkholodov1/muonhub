import { describe, expect, it } from "vitest";
import {
  mergeProposals,
  proposeBeta,
  proposeMpv,
  proposeNoiseThreshold,
  type StoredParameter,
} from "./calibration-routines.js";
import { buildAmplitudeHistogram } from "./spectrum.js";
import { gaussian, mulberry32, syntheticHours } from "./test-helpers.js";

const binning = { edges: Array.from({ length: 101 }, (_, i) => i * 2), unit: "mV" as const };
const sat = { value: 10_000, unit: "mV" as const };

function spectrum(withNoise: boolean): ReturnType<typeof buildAmplitudeHistogram> {
  const rng = mulberry32(3);
  const data: number[] = [];
  if (withNoise) for (let i = 0; i < 1000; i++) data.push(Math.abs(6 + 2 * gaussian(rng)));
  for (let i = 0; i < 20000; i++) data.push(80 + 12 * gaussian(rng));
  return buildAmplitudeHistogram(data, binning, sat);
}

describe("calibration routines only propose", () => {
  it("noise threshold from a histogram, with half-bin uncertainty and routine id", () => {
    const p = proposeNoiseThreshold(spectrum(true));
    expect(p.status).toBe("ok");
    expect(p.proposals[0]?.name).toBe("noiseThreshold");
    expect(p.proposals[0]?.value).toBeGreaterThan(10);
    expect(p.proposals[0]?.uncertainty).toBe(1);
    expect(p.proposals[0]?.origin).toBe("automatic");
    expect(p.proposals[0]?.routine).toMatch(/^suggestNoiseThreshold@/);
    const none = proposeNoiseThreshold(spectrum(false));
    expect(none.proposals).toHaveLength(0);
  });

  it("MPV proposal from the Moyal fit", () => {
    const p = proposeMpv(spectrum(false));
    expect(p.status).toBe("ok");
    expect(p.proposals[0]?.value).toBeGreaterThan(70);
    expect(p.proposals[0]?.value).toBeLessThan(90);
    expect(proposeMpv(buildAmplitudeHistogram([], binning, sat)).proposals).toHaveLength(0);
  });

  it("β and P₀ with residuals; recovers the planted β", () => {
    const p = proposeBeta(syntheticHours({ hours: 60 * 24, betaPctPerHpa: -0.12 }));
    expect(p.status).toBe("ok");
    const beta = p.proposals.find((q) => q.name === "betaPercentPerHpa");
    expect(beta?.value).toBeCloseTo(-0.12, 1);
    expect(p.proposals.find((q) => q.name === "p0Hpa")?.value).toBeCloseTo(768, 0);
    const residuals = p.diagnostics.residuals as { residualPercent: number }[];
    expect(residuals.length).toBeGreaterThan(1000);
    const meanAbs =
      residuals.reduce((s, r) => s + Math.abs(r.residualPercent), 0) / residuals.length;
    expect(meanAbs).toBeLessThan(2);
    const short = proposeBeta(syntheticHours({ hours: 24, betaPctPerHpa: -0.12 }));
    expect(short.status).toBe("not-computable");
    expect(short.proposals).toHaveLength(0);
  });

  it("β without temperature covariate and a not-significant fit is still proposed", () => {
    const hours = syntheticHours({ hours: 10 * 24, betaPctPerHpa: 0 }).map((h) => ({
      hourStart: h.hourStart,
      counts: h.counts,
      liveMs: h.liveMs,
      pressureHpa: h.pressureHpa as number,
    }));
    const p = proposeBeta(hours);
    expect(p.status).toBe("ok");
    expect(p.reason).toMatch(/^not significant/);
  });

  it("merge never changes a locked parameter", () => {
    const current: Record<string, StoredParameter> = {
      mpv: { value: 70, unit: "mV", origin: "manual", locked: true },
      noiseThreshold: { value: 20, unit: "mV", origin: "default", locked: false },
    };
    const m = mergeProposals(current, [
      { name: "mpv", value: 80, unit: "mV", origin: "automatic", routine: "fitMpv@2" },
      {
        name: "noiseThreshold",
        value: 25,
        unit: "mV",
        uncertainty: 1,
        origin: "automatic",
        routine: "x@1",
      },
      { name: "p0Hpa", value: 768, unit: "hPa", origin: "automatic", routine: "y@1" },
    ]);
    expect(m.parameters.mpv?.value).toBe(70);
    expect(m.refusedLocked).toEqual(["mpv"]);
    expect(m.applied).toEqual(["noiseThreshold", "p0Hpa"]);
    expect(m.parameters.noiseThreshold).toMatchObject({
      value: 25,
      origin: "automatic",
      uncertainty: 1,
    });
    expect(current.noiseThreshold?.value).toBe(20);
  });
});

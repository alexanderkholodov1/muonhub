/**
 * Data without an effect must show none, and data that cannot answer must say so (physics review,
 * 2026-12-22). Each case is one that used to give a confident wrong number.
 */
import { describe, expect, it } from "vitest";
import { fitBarometricBeta, type HourlyPoint } from "./barometric.js";
import { proposeBeta } from "./calibration-routines.js";
import { chiSquareCompatibility, correlationTest, crossCorrelation } from "./compare.js";
import { opposedRectanglesViewFactor, pairAcceptance } from "./geometry.js";
import { buildCorrectedRateInsights } from "./insights.js";
import type { NormalizedPoint } from "./normalize.js";
import { suggestNoiseThreshold } from "./noise.js";
import { binZScores } from "./quality.js";
import { buildAmplitudeHistogram, fitMpv } from "./spectrum.js";
import { surrogateTest } from "./surrogates.js";
import { gaussian, mulberry32 } from "./test-helpers.js";

const HOUR = 3_600_000;
const ar = (rng: () => number, n: number, phi: number): number[] => {
  let v = gaussian(rng);
  return Array.from({ length: n }, () => {
    v = phi * v + Math.sqrt(1 - phi * phi) * gaussian(rng);
    return v;
  });
};

describe("correlation of unrelated series", () => {
  it("a slow signal under counting noise is not taken for independent hours", () => {
    const trials = 200;
    let wrong = 0;
    for (let s = 0; s < trials; s++) {
      const rng = mulberry32(40_000 + s);
      const noisy = (): number[] => ar(rng, 720, 0.98).map((v) => v + gaussian(rng));
      const p = correlationTest(noisy(), noisy()).pValue;
      if (p !== undefined && p < 0.05) wrong++;
    }
    // 42 % with the lag-1 formula; 5 % is right (binomial 3σ of 200 trials: 4.6 %).
    expect(wrong / trials).toBeLessThan(0.1);
  }, 30_000);

  it("the best lag is never one with a handful of pairs", () => {
    const rng = mulberry32(8);
    for (let s = 0; s < 100; s++) {
      const x = ar(rng, 24, 0);
      const cc = crossCorrelation(
        x.map((_, i) => i * HOUR),
        x,
        ar(rng, 24, 0),
        HOUR,
        24,
      );
      expect(cc.best?.n).toBeGreaterThanOrEqual(12);
      expect(cc.tried).toBe(25);
    }
  });

  it("four points in a line are not proof, and what is not a number has no p-value", () => {
    expect(correlationTest([1, 2, 3, 4], [1, 2, 3, 4]).pValue ?? 1).toBeGreaterThan(0.05);
    expect(correlationTest([1, NaN, 3, 4, 5], [1, 2, 3, 4, 5]).status).toBe("not-computable");
    const flat = Array.from({ length: 50 }, () => 0.1 + 0.2);
    expect(correlationTest(flat, flat).status).toBe("not-computable");
  });
});

describe("χ² of raw counts", () => {
  const pt = (start: number, counts: number): NormalizedPoint => ({
    start,
    value: counts / 60,
    sigma: Math.sqrt(Math.max(counts, 1)) / 60,
    counts,
    uncorrected: false,
  });
  it("a dead detector is not compatible with a live one, in either order", () => {
    const dead = Array.from({ length: 24 }, (_, i) => pt(i, 0));
    const live = Array.from({ length: 24 }, (_, i) => pt(i, 8640));
    expect(chiSquareCompatibility(dead, live).status).toBe("not-computable");
    expect(chiSquareCompatibility(live, dead).status).toBe("not-computable");
  });
  it("identical signals agree with 5 counts per bin too", () => {
    const rng = mulberry32(12);
    const poisson = (mean: number): number => {
      let k = -1;
      for (let p = 1; p > Math.exp(-mean); k++) p *= rng();
      return k;
    };
    let wrong = 0;
    for (let s = 0; s < 400; s++) {
      const draw = (): NormalizedPoint[] => Array.from({ length: 48 }, (_, i) => pt(i, poisson(5)));
      if ((chiSquareCompatibility(draw(), draw()).pValue as number) < 0.05) wrong++;
    }
    expect(wrong / 400).toBeLessThan(0.085);
  });
});

describe("barometric β", () => {
  const hours = (
    seed: number,
    n: number,
    beta: number,
    drift: number,
    extra: Partial<HourlyPoint> = {},
  ): HourlyPoint[] => {
    const rng = mulberry32(seed);
    const p = ar(rng, n, 0.98).map((v) => 768 + 2 * v);
    const slow = ar(rng, n, 0.99);
    return p.map((pressureHpa, i) => {
      const mean =
        8640 * Math.exp((beta / 100) * (pressureHpa - 768) + drift * (slow[i] as number));
      return {
        hourStart: i * HOUR,
        counts: Math.round(mean + Math.sqrt(mean) * gaussian(rng)),
        liveMs: HOUR,
        pressureHpa,
        ...extra,
      };
    });
  };
  it("a constant temperature is no covariate", () => {
    const none = fitBarometricBeta(hours(3, 720, -0.2, 0));
    for (const temperatureC of [25, 25.3, 24.7]) {
      const fit = fitBarometricBeta(hours(3, 720, -0.2, 0, { temperatureC }));
      expect(fit.beta).toBeCloseTo(none.beta as number, 9);
      expect(fit.temperatureCoef).toBeUndefined();
    }
  });
  it("hours of two streams are not fitted together", () => {
    const low = hours(4, 360, 0, 0, { streamId: "low" });
    const high = hours(5, 360, 0, 0, { streamId: "high" }).map((h) => ({
      ...h,
      hourStart: h.hourStart + 360 * HOUR,
      pressureHpa: (h.pressureHpa as number) + 245,
    }));
    const p = proposeBeta([...low, ...high]);
    expect(p.status).toBe("invalid");
    expect(p.proposals).toHaveLength(0);
  });
  it("a rate that drifts on its own does not pass the gate as a pressure effect", () => {
    let applied = 0;
    for (let s = 0; s < 300; s++)
      if (fitBarometricBeta(hours(60_000 + s, 720, 0, 0.01)).applied) applied++;
    // 8.6 % before; the gate asks for 3σ.
    expect(applied / 300).toBeLessThan(0.025);
  }, 30_000);
  it("a few hours over a week are not enough", () => {
    const few = hours(6, 200, -0.2, 0).filter((_, i) => i % 50 === 0);
    expect(fitBarometricBeta(few).status).toBe("not-computable");
  });
});

describe("spectrum", () => {
  const edges = Array.from({ length: 251 }, (_, i) => i * 2);
  const binning = { edges, unit: "mV" as const };
  const sat = { value: 10_000, unit: "mV" as const };
  const spectrum = (seed: number, n: number, noise: number): number[] => {
    const rng = mulberry32(seed);
    return Array.from({ length: n }, () => {
      if (rng() < noise) return 30 + 8 * gaussian(rng);
      const z = gaussian(rng);
      return 180 + 20 * -Math.log(z * z); // Moyal of location 180 and scale 20
    });
  };
  it("a falling spectrum has no MPV", () => {
    const rng = mulberry32(2);
    const data = Array.from({ length: 200_000 }, () => -40 * Math.log(1 - rng()));
    const fit = fitMpv(buildAmplitudeHistogram(data, binning, sat));
    expect(fit.status).toBe("not-computable");
    expect(fit.mpv).toBeUndefined();
  });
  it("the particles' peak is fitted, not the taller noise lobe", () => {
    const fit = fitMpv(buildAmplitudeHistogram(spectrum(1, 50_000, 0.6), binning, sat));
    expect(fit.status).toBe("ok");
    expect(Math.abs((fit.mpv as number) - 180)).toBeLessThan(5 * (fit.sigmaMpv as number) + 1);
  });
  it("a noise lobe is found whatever its height, and none is invented", () => {
    for (const noise of [0.1, 0.2, 0.6])
      for (const n of [5000, 20_000, 200_000]) {
        const s = suggestNoiseThreshold(spectrum(7 + n, n, noise), binning);
        expect(s.status).toBe("ok");
        expect(s.suggestedThreshold as number).toBeGreaterThan(45);
        expect(s.suggestedThreshold as number).toBeLessThan(150);
      }
    for (let seed = 0; seed < 40; seed++)
      for (const n of [500, 5000])
        expect(suggestNoiseThreshold(spectrum(seed, n, 0), binning).status).toBe("not-computable");
  }, 30_000);
});

describe("hour-scale deviations", () => {
  it("hours without live time are not deviations of the others", () => {
    const rng = mulberry32(9);
    const hours = Array.from({ length: 168 }, (_, i) => {
      const nominal = i >= 60 && i < 72;
      const mean = 2.4 * 3600 * 0.88;
      return {
        hourStart: i * HOUR,
        counts: Math.round(mean + Math.sqrt(mean) * gaussian(rng)),
        completeMinutes: 60,
        ...(nominal
          ? { liveSource: "nominal" as const }
          : { liveSource: "counter" as const, liveMs: HOUR * 0.88 }),
      };
    });
    const r = buildCorrectedRateInsights(hours);
    expect(r.deviations.deviations).toEqual([]);
    expect(r.hoursLeftOut).toBe(12);
  });
});

describe("limits", () => {
  it("a detector that counted nothing has a rate of zero, not an unknown one", () => {
    const bin = { start: 0, minutes: 60, counts: 0, liveS: 3600, nominalS: 3600 };
    expect(binZScores([{ ...bin, uncorrected: false, coverage: 1 }]).meanRate).toBe(0);
  });
  it("a statistic that no surrogate can compute is not significant", () => {
    let first = true;
    const r = surrogateTest([1, 2, 3, 4], [1, 2, 3, 4], {
      statistic: () => {
        const v = first ? 1 : NaN;
        first = false;
        return v;
      },
      method: { kind: "block-bootstrap", blockLength: 2 },
      count: 99,
      rng: mulberry32(1),
    });
    expect(r.pValue).toBe(1);
  });
  it("acceptance matches the closed form down to plates that nearly touch", () => {
    const plate = (z: number) => ({ x: 0, y: 0, z, widthCm: 5, lengthCm: 5 });
    for (const d of [0.01, 0.1, 0.2, 0.5, 5, 50]) {
      const g = pairAcceptance(plate(0), plate(d)).etendue;
      const exact = Math.PI * 25 * opposedRectanglesViewFactor(5, 5, d);
      expect(Math.abs(g / exact - 1)).toBeLessThan(1e-4);
    }
    expect(() => pairAcceptance(plate(0), plate(0))).toThrow(RangeError);
    // Crossing plates have no acceptance; the general quadrature agrees with the parallel one.
    expect(() => pairAcceptance(plate(0), { ...plate(0.1), tiltDeg: 30 })).toThrow(RangeError);
    const tilted = pairAcceptance(plate(0), { ...plate(8), tiltDeg: 1e-6 }).etendueCos2;
    expect(tilted / pairAcceptance(plate(0), plate(8)).etendueCos2).toBeCloseTo(1, 4);
  });
});

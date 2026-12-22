/** Spec 0102 CA1, CA2: known answers for the proofs of concept. */
import { describe, expect, it } from "vitest";
import type { HourlyRate } from "./anomalies.js";
import { learnRate, type LearnHour } from "./learned-rate.js";
import { simultaneousDeviations } from "./simultaneous.js";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Deterministic normal noise. */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  const u = (): number => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return ((z ^ (z >>> 15)) >>> 0) / 2 ** 32;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

function station(
  seed: number,
  days: number,
  dip?: { at: number; hours: number; by: number },
): HourlyRate[] {
  const n = noise(seed);
  return Array.from({ length: days * 24 }, (_, i) => {
    const inDip = dip !== undefined && i >= dip.at && i < dip.at + dip.hours;
    // A daily cycle common to both stations: it must not count as something simultaneous.
    const daily = 0.02 * Math.sin((2 * Math.PI * i) / 24);
    return {
      hourStart: T0 + i * HOUR,
      rate: 2 + daily + 0.03 * n() - (inDip ? dip.by : 0),
      sigma: 0.025,
    };
  });
}

describe("simultaneousDeviations", () => {
  it("finds a dip planted in both stations, and says how rare it is", () => {
    const dip = { at: 400, hours: 6, by: 0.15 };
    const r = simultaneousDeviations([station(1, 40, dip), station(2, 40, dip)]);
    expect(r.status).toBe("ok");
    const found = r.runs.find((x) => x.start <= T0 + 401 * HOUR && x.end >= T0 + 405 * HOUR);
    expect(found?.sign).toBe(-1);
    expect(found?.pValue).toBeLessThan(0.05);
  });

  it("without anything in common, the smallest p is below 5 % in few pairs", () => {
    let low = 0;
    for (let k = 0; k < 40; k++) {
      const r = simultaneousDeviations([station(100 + k, 30), station(900 + k, 30)], {
        threshold: 1,
      });
      if (r.runs.some((x) => (x.pValue ?? 1) < 0.05)) low += 1;
    }
    expect(low).toBeLessThanOrEqual(6);
  });

  it("gives no probability with a few days, and nothing with one station", () => {
    const dip = { at: 60, hours: 6, by: 0.3 };
    const short = simultaneousDeviations([station(1, 6, dip), station(2, 6, dip)]);
    expect(short.runs.length).toBeGreaterThan(0);
    expect(short.runs[0]?.pValue).toBeUndefined();
    expect(simultaneousDeviations([station(1, 30)]).status).toBe("not-computable");
  });
});

function climate(seed: number, days: number, curved: number): LearnHour[] {
  const n = noise(seed);
  return Array.from({ length: days * 24 }, (_, i) => {
    const pressureHpa = 768 + 1.5 * Math.cos((4 * Math.PI * i) / 24) + 2 * Math.sin(i / 70);
    const temperatureC = 20 + 6 * Math.sin((2 * Math.PI * i) / 24) + 2 * Math.sin(i / 50);
    return {
      hourStart: T0 + i * HOUR,
      rate: 2 * (1 - 0.0015 * (pressureHpa - 768)) + curved * (temperatureC - 20) ** 2 + 0.02 * n(),
      sigma: 0.02,
      pressureHpa,
      temperatureC,
    };
  });
}

describe("learnRate", () => {
  it("adds something only where there is something to learn", () => {
    const yes = learnRate(climate(3, 40, 0.002));
    expect(yes.better).toBe(true);
    expect(yes.rms.learned).toBeLessThan(yes.rms.pressure);
    expect(yes.rms.learned).toBeGreaterThan(0.9 * yes.rms.floor);
    const no = [4, 5, 6, 7, 8].filter((s) => learnRate(climate(s, 40, 0)).better);
    expect(no).toEqual([]);
  });
  it("refuses a short history", () => {
    expect(learnRate(climate(3, 5, 0)).status).toBe("not-computable");
  });
});

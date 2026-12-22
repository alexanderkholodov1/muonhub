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
    const r = simultaneousDeviations([[station(1, 40, dip)], [station(2, 40, dip)]]);
    expect(r.status).toBe("ok");
    const found = r.runs.find((x) => x.start <= T0 + 401 * HOUR && x.end >= T0 + 405 * HOUR);
    expect(found?.sign).toBe(-1);
    expect(found?.pValue).toBeLessThan(0.05);
  });

  it("without anything in common, the smallest p is below 5 % in few pairs", () => {
    let low = 0;
    for (let k = 0; k < 40; k++) {
      const r = simultaneousDeviations([[station(100 + k, 30)], [station(900 + k, 30)]], {
        threshold: 1,
      });
      if (r.runs.some((x) => (x.pValue ?? 1) < 0.05)) low += 1;
    }
    expect(low).toBeLessThanOrEqual(6);
  });

  it("a dip in one station only is not simultaneous, however many detectors saw it", () => {
    const dip = { at: 400, hours: 6, by: 0.3 };
    // The other station may follow by chance, helped by the daily cycle both share: then it is a
    // candidate, and its probability by chance must seldom be low.
    const low: number[] = [];
    let candidates = 0;
    for (let k = 0; k < 20; k++) {
      const other = [station(500 + k, 40)];
      for (const own of [
        [station(k + 1, 40, dip)],
        [station(k + 1, 40, dip), station(k + 50, 40, dip)],
      ]) {
        const r = simultaneousDeviations([own, other]);
        expect(r.status).toBe("ok");
        candidates += r.runs.length;
        low.push(...r.runs.map((x) => x.pValue ?? 0).filter((p) => p < 0.05));
      }
    }
    expect(candidates).toBeLessThanOrEqual(10);
    // A calibrated probability is under 5 % in at most about 5 % of all comparisons, with or without a
    // candidate.
    expect(low.length).toBeLessThanOrEqual(2);
  });

  it("a gap shared by the stations does not make chance look rare", () => {
    let low = 0;
    const gap = (r: HourlyRate[]) => r.filter((_, i) => i < 10 * 24 || i >= 40 * 24);
    for (let k = 0; k < 40; k++) {
      const r = simultaneousDeviations([[gap(station(100 + k, 60))], [gap(station(900 + k, 60))]], {
        threshold: 1,
      });
      if (r.runs.some((x) => (x.pValue ?? 1) < 0.05)) low += 1;
    }
    expect(low).toBeLessThanOrEqual(4);
  });

  it("stations that never recorded at the same time cannot be compared", () => {
    const [a, b] = [station(1, 40), station(2, 40)];
    const r = simultaneousDeviations([[a.slice(0, 400)], [b.slice(500)]]);
    expect(r.status).toBe("not-computable");
  });

  it("gives no probability with a few days, and nothing with one station", () => {
    const dip = { at: 60, hours: 6, by: 0.3 };
    const short = simultaneousDeviations([[station(1, 6, dip)], [station(2, 6, dip)]]);
    expect(short.runs.length).toBeGreaterThan(0);
    expect(short.runs[0]?.pValue).toBeUndefined();
    expect(simultaneousDeviations([[station(1, 30)]]).status).toBe("not-computable");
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
  it("slow changes that nothing explains seldom look like learning", () => {
    let wrong = 0;
    for (let k = 0; k < 60; k++) {
      const n = noise(3000 + k);
      let slow = 0;
      const hours = climate(4000 + k, 30, 0).map((h) => {
        slow = 0.97 * slow + 0.01 * n();
        return { ...h, rate: h.rate + slow };
      });
      if (learnRate(hours).better) wrong += 1;
    }
    expect(wrong).toBeLessThanOrEqual(4);
  });
  it("refuses a short history", () => {
    expect(learnRate(climate(3, 5, 0)).status).toBe("not-computable");
  });
});

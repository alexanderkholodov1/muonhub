import { describe, expect, it } from "vitest";
import {
  allBinQuadratures,
  binCount,
  binDirection,
  binFromIndex,
  binIndex,
  binQuadrature,
  directionBins,
  pairEfficiencySum,
  parallelRectanglesViewFactor,
} from "./acceptance.js";
import { plannedMuograph, type TelescopeGeometry } from "./geometry.js";
import { SeededRandom } from "./mc.js";

const g = plannedMuograph();

describe("angular bins (FR4)", () => {
  it("81 bins for 5 + 5 strips, index round trip", () => {
    expect(binCount(g)).toBe(81);
    expect(binIndex(g, 0, 0)).toBe(40);
    expect(binIndex(g, 5, 0)).toBe(-1);
    for (const b of directionBins(g)) expect(binFromIndex(g, b.index)).toEqual(b);
  });

  it("the central bin points along the axis; spread is a few degrees", () => {
    const tilted: TelescopeGeometry = { ...g, pointing: { zenithDeg: 60, azimuthDeg: 90 } };
    const d = binDirection(binQuadrature(tilted, { index: 40, di: 0, dj: 0 }));
    expect(d.zenithDeg).toBeCloseTo(60, 6);
    expect(d.azimuthDeg).toBeCloseTo(90, 6);
    expect(d.spreadDeg).toBeGreaterThan(2);
    expect(d.spreadDeg).toBeLessThan(8);
    expect(d.tanX).toBeCloseTo(0, 12);
  });
});

describe("acceptance (FR5)", () => {
  it("sum over bins equals the étendue of two parallel squares, π·A·F (view factor, Howell C-11)", () => {
    const total = allBinQuadratures(g).reduce((s, q) => s + q.etendue, 0);
    const closed = Math.PI * 25 * 25 * parallelRectanglesViewFactor(25, 25, 50);
    expect(total / closed - 1).toBeLessThan(1e-9);
    expect(closed / total - 1).toBeLessThan(1e-9);
  });

  it("view factor limits: far → A/(πc²); near → 1", () => {
    expect(parallelRectanglesViewFactor(1, 1, 1000) * Math.PI * 1e6).toBeCloseTo(1, 3);
    expect(parallelRectanglesViewFactor(1e4, 1e4, 1)).toBeGreaterThan(0.999);
  });

  it("small-pixel limit: pair étendue → w⁴ cos⁴θ / D²", () => {
    const small: TelescopeGeometry = {
      ...g,
      pitchCm: 0.1,
      stripWidthCm: 0.1,
      stationZCm: [0, 100],
    };
    const q = binQuadrature(small, { index: 0, di: 3, dj: -2 });
    const d = 100;
    const r2 = 0.09 + 0.04 + d * d;
    const cos = d / Math.sqrt(r2);
    expect(q.pairEtendue / ((0.1 ** 4 * cos ** 4) / (d * d)) - 1).toBeLessThan(1e-4);
    expect(q.multiplicity).toBe(2 * 3);
  });

  it("Monte Carlo cross-check of one bin (independent 4D sampling), within 2 %", () => {
    const rng = new SeededRandom(7);
    const q = binQuadrature(g, { index: binIndex(g, 1, 2), di: 1, dj: 2 });
    const n = 400_000;
    let s = 0;
    for (let k = 0; k < n; k++) {
      // Pixel (0,0) of the rear plane, pixel (1,2) of the front plane.
      const x1 = (rng.uniform() - 0.5) * 5;
      const y1 = (rng.uniform() - 0.5) * 5;
      const x2 = 5 + (rng.uniform() - 0.5) * 5;
      const y2 = 10 + (rng.uniform() - 0.5) * 5;
      const r2 = (x2 - x1) ** 2 + (y2 - y1) ** 2 + 2500;
      s += 2500 / (r2 * r2);
    }
    const mc = (s / n) * 25 * 25;
    expect(Math.abs(mc / q.pairEtendue - 1)).toBeLessThan(0.02);
  });

  it("efficiency products: all ones give the multiplicity; one dead strip removes its pairs", () => {
    const b = { index: binIndex(g, 1, 0), di: 1, dj: 0 };
    expect(pairEfficiencySum(g, b, undefined)).toBe(20);
    const eff = new Array<number>(20).fill(1);
    eff[0] = 0; // station 0, X strip 0
    expect(pairEfficiencySum(g, b, eff)).toBe(15);
    const three: TelescopeGeometry = {
      ...g,
      stationZCm: [0, 25, 50],
      channelMap: g.channelMap.concat(g.channelMap.slice(10).map((c) => ({ ...c, station: 2 }))),
    };
    expect(pairEfficiencySum(three, b, undefined)).toBe(20);
  });
});

import { describe, expect, it } from "vitest";
import { allBinQuadratures } from "./acceptance.js";
import { compareOpenSky, foldOpenSky } from "./expected.js";
import { IntegralFluxTable, USFQ_SITE } from "./flux.js";
import { plannedMuograph } from "./geometry.js";
import { SeededRandom } from "./mc.js";

const table = new IntegralFluxTable(USFQ_SITE);

describe("acceptance-folded open sky (FR7)", () => {
  it("vertical telescope: folded rate ≈ étendue-weighted flux; symmetric bins equal", () => {
    const g = plannedMuograph();
    const f = foldOpenSky(g, table);
    const centre = f.bins[40]!;
    expect(centre.direction.zenithDeg).toBeCloseTo(0, 6);
    // Near the axis the flux is ~flat: rate ≈ étendue × Φ(>p0, vertical) within 2 %.
    expect(centre.rate / (centre.etendue * table.above(f.params.pMinGeV, 1))).toBeGreaterThan(0.97);
    expect(centre.rate / (centre.etendue * table.above(f.params.pMinGeV, 1))).toBeLessThanOrEqual(
      1,
    );
    expect(f.bins[0]!.rate).toBeCloseTo(f.bins[80]!.rate, 12);
    expect(f.totalRate).toBeGreaterThan(1);
    expect(f.params.fluxModel).toMatch(/reyna/);
  });

  it("tilting to 60° lowers the rate roughly like cos²θ; efficiencies scale it", () => {
    const v = foldOpenSky(plannedMuograph(), table).totalRate;
    const t = foldOpenSky(plannedMuograph({ zenithDeg: 60, azimuthDeg: 0 }), table).totalRate;
    expect(t / v).toBeGreaterThan(0.2);
    expect(t / v).toBeLessThan(0.35);
    const g = plannedMuograph();
    const half = foldOpenSky(g, table, {
      efficiencies: new Array<number>(20).fill(Math.SQRT1_2),
      quadratures: allBinQuadratures(g),
    }).totalRate;
    expect(half / v).toBeCloseTo(0.25, 10);
  });

  it("comparison: Poisson draws from the expectation give a reasonable p-value and â ≈ 1", () => {
    const expected = foldOpenSky(plannedMuograph(), table).bins.map((b) => b.rate * 86400);
    const rng = new SeededRandom(3);
    const pois = (mu: number): number => {
      // Normal approximation is adequate for these counts (≥ 100).
      return Math.max(
        0,
        Math.round(
          mu +
            Math.sqrt(mu) *
              Math.sqrt(-2 * Math.log(rng.uniform())) *
              Math.cos(2 * Math.PI * rng.uniform()),
        ),
      );
    };
    const observed = expected.map(pois);
    const c = compareOpenSky(observed, expected);
    expect(c.pValue).toBeGreaterThan(0.001);
    expect(Math.abs(c.normalization - 1)).toBeLessThan(4 * c.normalizationError);
    expect(c.ndf).toBe(80);
    // A distorted shape is detected.
    const distorted = observed.map((n, i) => (i < 40 ? Math.round(n * 1.3) : n));
    expect(compareOpenSky(distorted, expected).pValue).toBeLessThan(1e-6);
  });

  it("absent observations are skipped; mismatches throw", () => {
    const c = compareOpenSky([10, null, 12, 0], [10, 10, 10, 1]);
    expect(c.bins).toBe(3);
    expect(c.pulls[1]).toBeNull();
    // A dead detector does not agree with the model.
    expect(compareOpenSky([0, 0, 0], [10, 10, 10])).toMatchObject({
      status: "no-tracks",
      normalization: 0,
      pValue: null,
      pulls: [null, null, null],
    });
    // The right shape at a tenth of the rate: the p-value is good and the normalization is not.
    const tenth = compareOpenSky([100, 100, 100], [1000, 1000, 1000]);
    expect(tenth.pValue).toBeCloseTo(1, 6);
    expect(tenth.normalizationPull).toBeLessThan(-4);
    expect(() => compareOpenSky([1], [1, 2])).toThrow();
    expect(() => compareOpenSky([1, null], [1, 2])).toThrow();
  });
});

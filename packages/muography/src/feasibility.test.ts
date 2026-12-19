import { describe, expect, it } from "vitest";
import { feasibility, rankTargets, stationMuonRate } from "./feasibility.js";
import { IntegralFluxTable, USFQ_SITE } from "./flux.js";
import { plannedMuograph } from "./geometry.js";
import { minimumMomentum } from "./opacity.js";

const table = new IntegralFluxTable(USFQ_SITE);

describe("feasibility (FR12)", () => {
  it("station rate of a flat horizontal station ≈ A·∫Φ cosθ dΩ (vertical telescope)", () => {
    const g = plannedMuograph();
    const p0 = minimumMomentum(10);
    // Independent: Simpson over θ for a horizontal plane.
    let s = 0;
    const n = 2000;
    for (let i = 0; i <= n; i++) {
      const th = ((Math.PI / 2) * i) / n;
      const w = i === 0 || i === n ? 1 : i % 2 === 0 ? 2 : 4;
      s += w * table.above(p0, Math.cos(th)) * Math.cos(th) * Math.sin(th);
    }
    const ref = (625 * 2 * Math.PI * (s * (Math.PI / 2 / n))) / 3;
    expect(stationMuonRate(g, table, p0) / ref).toBeCloseTo(1, 3);
  });

  it("reports rates, resolution, exposure and ranks a thin target before a thick one", () => {
    const g = plannedMuograph({ zenithDeg: 70, azimuthDeg: 0 });
    const r = feasibility({
      geometry: g,
      table,
      target: 500,
      relativePrecision: 0.1,
      contrastOpacity: 600,
    });
    expect(r.bins).toHaveLength(81);
    expect(r.totalTargetRatePerS).toBeLessThan(r.totalOpenSkyRatePerS);
    expect(r.medianExposureS).toBeGreaterThan(0);
    expect(r.bins[40]!.resolutionDeg).toBeGreaterThan(1);
    expect(r.bins[40]!.contrastExposureS).toBeGreaterThan(r.bins[40]!.exposureS / 100);
    expect(r.accidentalRatePerS).toBeGreaterThan(0);
    expect(r.bestBins.length).toBeGreaterThan(0);
    const ranked = rankTargets({ geometry: g, table, relativePrecision: 0.1 }, [
      { name: "hill", opacity: 20000 },
      { name: "building", opacity: 300 },
    ]);
    expect(ranked[0]!.name).toBe("building");
    expect(ranked[0]!.meanTransmission).toBeGreaterThan(ranked[1]!.meanTransmission);
  });
});

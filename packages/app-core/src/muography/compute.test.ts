import { describe, expect, it } from "vitest";
import { plannedMuograph } from "@muonhub/muography";
import { analyse, simulateExposure } from "./compute.js";

describe("muography computations", () => {
  it("recovers open sky and a planted opacity from the virtual muograph", () => {
    const g = plannedMuograph();
    const sky = simulateExposure({ seed: 11, hours: 0.5, targetOpacity: null });
    const target = simulateExposure({ seed: 12, hours: 0.5, targetOpacity: 600 });
    const a = analyse(g, sky.exposure, target.exposure);
    // Self-consistency (simulator and model share the flux): normalization ≈ 1 within 5σ.
    expect(Math.abs(a.openSky.normalization - 1)).toBeLessThan(5 * a.openSky.normalizationError);
    // Opacity of well-populated bins around the planted 600 g/cm² (statistical spread of 30 min).
    const good = a.bins
      .filter((b) => (sky.exposure.counts[b.index] ?? 0) >= 80 && b.opacity?.value != null)
      .map((b) => b.opacity!.value!)
      .sort((x, y) => x - y);
    expect(good.length).toBeGreaterThan(5);
    const median = good[Math.floor(good.length / 2)]!;
    expect(median).toBeGreaterThan(450);
    expect(median).toBeLessThan(750);
    // Transmission intervals bracket their point estimates.
    for (const b of a.bins) {
      const tr = b.transmission;
      if (tr?.value == null) continue;
      expect(tr.interval.lower).toBeLessThanOrEqual(tr.value);
      expect(tr.interval.upper).toBeGreaterThanOrEqual(tr.value);
    }
    expect(sky.tracks.length).toBeGreaterThan(0);
    expect(sky.exposure.stripHits?.[0]).toHaveLength(g.nx);
  }, 15_000);
});

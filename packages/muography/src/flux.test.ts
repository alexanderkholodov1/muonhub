import { describe, expect, it } from "vitest";
import {
  altitudeFactor,
  differentialIntensity,
  integralIntensity,
  IntegralFluxTable,
  momentumFromKinetic,
  MUON_MASS_GEV,
  reynaDifferential,
  reynaVertical,
  SEA_LEVEL,
  USFQ_SITE,
} from "./flux.js";

describe("open-sky flux model (FR6)", () => {
  it("Reyna (2006) vertical spectrum: I_V(1 GeV) = c1 = 0.00253 and the exponent at 10 GeV", () => {
    expect(reynaVertical(1)).toBeCloseTo(0.00253, 12);
    // L = 1: exponent = c2 + c3 + c4 + c5 = 1.2989.
    expect(reynaVertical(10)).toBeCloseTo(0.00253 * 10 ** -1.2989, 12);
    expect(reynaVertical(0)).toBe(0);
  });

  it("zenith form I(p, θ) = cos³θ · I_V(p cosθ)", () => {
    expect(reynaDifferential(10, 0.5)).toBeCloseTo(0.125 * reynaVertical(5), 14);
    expect(reynaDifferential(10, 0)).toBe(0);
  });

  it("sea-level vertical integral above 1 GeV/c ≈ 70 m⁻² s⁻¹ sr⁻¹ (PDG Review of Particle Physics, Cosmic rays §30.3), within 10 %", () => {
    const i = integralIntensity(1, 1, SEA_LEVEL);
    expect(i).toBeGreaterThan(0.0063);
    expect(i).toBeLessThan(0.0077);
  });

  it("Hebbeker–Timmermans altitude factor: h = 1000 m, p = 10 GeV → 1.08 (their worked example)", () => {
    expect(altitudeFactor(10, 1000)).toBeCloseTo(1.08, 2);
    expect(altitudeFactor(5, 0)).toBe(1);
    expect(differentialIntensity(3, 1, USFQ_SITE)).toBeCloseTo(
      reynaVertical(3) * altitudeFactor(3, 2400),
      14,
    );
  });

  it("angular shape at 1 GeV threshold is close to cos²θ (≈ 0.25–0.32 at 60°)", () => {
    const r = integralIntensity(1, 0.5, SEA_LEVEL) / integralIntensity(1, 1, SEA_LEVEL);
    expect(r).toBeGreaterThan(0.25);
    expect(r).toBeLessThan(0.32);
    expect(integralIntensity(1, 0, SEA_LEVEL)).toBe(0);
    expect(integralIntensity(2e5, 1, SEA_LEVEL)).toBe(0);
  });

  it("the precomputed table agrees with direct integration within 0.5 %", () => {
    const t = new IntegralFluxTable(USFQ_SITE);
    for (const [p, c] of [
      [0.09, 1],
      [1, 0.7],
      [12.3, 0.33],
      [150, 0.91],
    ] as const) {
      const d = integralIntensity(p, c, USFQ_SITE);
      expect(Math.abs(t.above(p, c) / d - 1)).toBeLessThan(0.005);
    }
    expect(t.above(1, 0)).toBe(0);
    expect(t.above(2e5, 1)).toBe(0);
  });

  it("momentum sampling inverts the integral spectrum", () => {
    const t = new IntegralFluxTable(SEA_LEVEL);
    const p = t.sampleMomentum(0.5, 0.1, 1);
    expect(t.above(p, 1) / t.above(0.1, 1)).toBeCloseTo(0.5, 3);
  });

  it("kinetic energy to momentum", () => {
    expect(momentumFromKinetic(0)).toBe(0);
    // PDG table row: T = 1 GeV ↔ p = 1.101 GeV/c.
    expect(momentumFromKinetic(1)).toBeCloseTo(1.101, 3);
    expect(MUON_MASS_GEV).toBeCloseTo(0.10566, 5);
  });
});

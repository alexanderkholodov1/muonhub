/**
 * Open-sky muon flux model (spec 0096 FR6).
 *
 * Model `reyna2006-bugaev+ht2002-altitude`, version 1:
 *
 * 1. **Sea level, all zenith angles** — D. Reyna, "A simple parameterization of the cosmic-ray muon
 *    momentum spectra at the surface as a function of zenith angle", arXiv:hep-ph/0604145 (2006),
 *    Eqs. 2–3 with the "Best Fit" coefficients quoted from the paper:
 *      I(p, θ) = cos³θ · I_V(ζ),  ζ = p·cosθ,
 *      I_V(ζ) = c1 · ζ^−(c2 + c3·L + c4·L² + c5·L³),  L = log10(ζ / GeV),
 *      c1 = 0.00253, c2 = 0.2455, c3 = 1.288, c4 = −0.2555, c5 = 0.0209,
 *    in cm⁻² s⁻¹ sr⁻¹ (GeV/c)⁻¹. Stated validity: 1 GeV/c < p < 2000 GeV/c / cosθ. It is a
 *    flat-Earth form; it degrades near the horizon (θ ≳ 80°).
 * 2. **Altitude** — T. Hebbeker and C. Timmermans, Astropart. Phys. 18 (2002) 107,
 *    arXiv:hep-ph/0102042, Eq. 1: Φ(h)/Φ(0) = exp(h / L), L = 4900 m + 750 m · p/GeV, fitted for
 *    p > 10 GeV/c and h < ~1000 m (vertical). Muography studies apply it beyond that range
 *    (e.g. Lesparre et al., Geophys. J. Int. 183 (2010) 1348); here it is a **declared
 *    extrapolation** (Quito ≈ 2850 m, low momenta), so the absolute normalization carries a model
 *    uncertainty (`MODEL_NORMALIZATION_UNCERTAINTY`) that is reported separately from counting
 *    errors. Transmission ratios depend only on the spectral shape, whose uncertainty is not included.
 *
 * Below 1 GeV/c the Reyna form is used as an extrapolation (declared). There it gives 2.5 times fewer muons
 * than EcoMug at 0.3 GeV/c, and the opacities of thin targets depend on it (spec 0114).
 */

export const FLUX_MODEL_ID = "reyna2006-bugaev+ht2002-altitude";
export const FLUX_MODEL_VERSION = 1;
/** Declared 1σ relative uncertainty of the absolute open-sky normalization at the site. */
export const MODEL_NORMALIZATION_UNCERTAINTY = 0.2;

export const MUON_MASS_GEV = 0.1056583755;

const C1 = 0.00253;
const C2 = 0.2455;
const C3 = 1.288;
const C4 = -0.2555;
const C5 = 0.0209;

export interface Site {
  /** Altitude above sea level (m). */
  readonly altitudeM: number;
}

/** Quito / USFQ (Cumbayá ≈ 2400 m; Quito ≈ 2850 m). The declared default is 2400 m (USFQ). */
export const USFQ_SITE: Site = { altitudeM: 2400 };
export const SEA_LEVEL: Site = { altitudeM: 0 };

/** Vertical differential intensity at sea level, cm⁻² s⁻¹ sr⁻¹ (GeV/c)⁻¹. */
export function reynaVertical(pGeV: number): number {
  if (!(pGeV > 0)) return 0;
  const l = Math.log10(pGeV);
  const exponent = C2 + C3 * l + C4 * l * l + C5 * l * l * l;
  return C1 * Math.pow(pGeV, -exponent);
}

/** Differential intensity at sea level for zenith θ (given as cosθ). */
export function reynaDifferential(pGeV: number, cosZenith: number): number {
  if (cosZenith <= 0) return 0;
  return cosZenith ** 3 * reynaVertical(pGeV * cosZenith);
}

/** Hebbeker–Timmermans altitude factor exp(h / (4900 m + 750 m·p/GeV)). */
export function altitudeFactor(pGeV: number, altitudeM: number): number {
  return Math.exp(altitudeM / (4900 + 750 * pGeV));
}

/** Differential intensity at the site, cm⁻² s⁻¹ sr⁻¹ (GeV/c)⁻¹. */
export function differentialIntensity(pGeV: number, cosZenith: number, site: Site): number {
  return reynaDifferential(pGeV, cosZenith) * altitudeFactor(pGeV, site.altitudeM);
}

/** Upper momentum limit of every integral (GeV/c); the remainder above it is negligible (< 1e-6). */
export const P_MAX_GEV = 1e5;

/**
 * Integral intensity above pMin (cm⁻² s⁻¹ sr⁻¹) by Simpson's rule in ln p (dp = p·d ln p), direct
 * evaluation — the reference against which `IntegralFluxTable` is tested.
 */
export function integralIntensity(
  pMinGeV: number,
  cosZenith: number,
  site: Site,
  intervals = 2000,
): number {
  if (cosZenith <= 0) return 0;
  const a = Math.log(Math.max(pMinGeV, 1e-4));
  const b = Math.log(P_MAX_GEV);
  if (a >= b) return 0;
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const h = (b - a) / n;
  const f = (lp: number): number => {
    const p = Math.exp(lp);
    return differentialIntensity(p, cosZenith, site) * p;
  };
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += (i % 2 === 0 ? 2 : 4) * f(a + i * h);
  return (s * h) / 3;
}

/**
 * Precomputed integral intensity Φ(>p, cosθ) on a grid (cosθ × ln p), with linear interpolation in
 * cosθ and in ln Φ versus ln p. Built once per site; used wherever many evaluations are needed.
 */
export class IntegralFluxTable {
  readonly site: Site;
  private readonly cosGrid: number[];
  private readonly lnP: number[];
  /** values[ci][pi] = Φ(> p_pi, cos_ci). */
  private readonly values: number[][];
  private readonly lnPMin: number;
  private readonly dLnP: number;

  constructor(site: Site, options: { cosSteps?: number; pSteps?: number; pMinGeV?: number } = {}) {
    this.site = site;
    const cosSteps = options.cosSteps ?? 100;
    const pSteps = options.pSteps ?? 600;
    const pMin = options.pMinGeV ?? 0.01;
    this.lnPMin = Math.log(pMin);
    this.dLnP = (Math.log(P_MAX_GEV) - this.lnPMin) / pSteps;
    this.cosGrid = Array.from({ length: cosSteps + 1 }, (_, i) => i / cosSteps);
    this.lnP = Array.from({ length: pSteps + 1 }, (_, i) => this.lnPMin + i * this.dLnP);
    this.values = this.cosGrid.map((c) => {
      const out = new Array<number>(pSteps + 1).fill(0);
      if (c <= 0) return out;
      // Cumulative integral from P_MAX downward; each step by 4-point Gauss–Legendre on ln p.
      const g = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
      const gw = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];
      for (let i = pSteps - 1; i >= 0; i--) {
        const mid = this.lnP[i]! + this.dLnP / 2;
        let s = 0;
        for (let k = 0; k < 4; k++) {
          const lp = mid + (g[k]! * this.dLnP) / 2;
          const p = Math.exp(lp);
          s += gw[k]! * differentialIntensity(p, c, site) * p;
        }
        out[i] = out[i + 1]! + (s * this.dLnP) / 2;
      }
      return out;
    });
  }

  /** Φ(> pMin) at cosθ, cm⁻² s⁻¹ sr⁻¹. */
  above(pMinGeV: number, cosZenith: number): number {
    if (cosZenith <= 0) return 0;
    const c = Math.min(1, cosZenith);
    const steps = this.cosGrid.length - 1;
    const x = c * steps;
    const ci = Math.min(steps - 1, Math.floor(x));
    const fc = x - ci;
    const v0 = this.atP(ci, pMinGeV);
    const v1 = this.atP(ci + 1, pMinGeV);
    return v0 * (1 - fc) + v1 * fc;
  }

  private atP(ci: number, pMinGeV: number): number {
    const row = this.values[ci]!;
    const lp = Math.log(Math.max(pMinGeV, Math.exp(this.lnPMin)));
    const y = (lp - this.lnPMin) / this.dLnP;
    const last = row.length - 1;
    if (y >= last) return 0;
    const pi = Math.max(0, Math.floor(y));
    const f = y - pi;
    const a = row[pi]!;
    const b = row[pi + 1]!;
    if (a <= 0) return 0;
    if (b <= 0) return a * (1 - f);
    return Math.exp(Math.log(a) * (1 - f) + Math.log(b) * f);
  }

  /**
   * Inverse CDF of momentum at cosθ above pMin: the p with Φ(>p) = u·Φ(>pMin), u ∈ (0, 1).
   * Used by the Monte Carlo to give each muon a momentum.
   */
  sampleMomentum(u: number, pMinGeV: number, cosZenith: number): number {
    const total = this.above(pMinGeV, cosZenith);
    const target = u * total;
    let lo = Math.log(pMinGeV);
    let hi = Math.log(P_MAX_GEV);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (this.above(Math.exp(mid), cosZenith) > target) lo = mid;
      else hi = mid;
    }
    return Math.exp((lo + hi) / 2);
  }
}

/** Momentum (GeV/c) of a muon with kinetic energy T (GeV). */
export function momentumFromKinetic(tGeV: number): number {
  const e = tGeV + MUON_MASS_GEV;
  return Math.sqrt(e * e - MUON_MASS_GEV * MUON_MASS_GEV);
}

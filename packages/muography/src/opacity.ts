/**
 * Opacity ↔ minimum momentum (spec 0096 FR10).
 *
 * Opacity X = ∫ρ ds along the line of sight, in g cm⁻² of **standard rock** (Z = 11, A = 22,
 * ρ = 2.65 g cm⁻³). The minimum momentum a muon needs to cross X is read from the CSDA range of
 * the PDG table "Muons in standard rock" (D. E. Groom, N. V. Mokhov, S. I. Striganov, Atomic Data
 * and Nuclear Data Tables 78 (2001) 183; file
 * https://pdg.lbl.gov/2024/AtomicNuclearProperties/MUE/muE_standard_rock.txt, retrieved
 * 2026-12-19). The rows below are copied from that file: kinetic energy T (MeV), momentum p
 * (MeV/c), CSDA range (g cm⁻²).
 *
 * First-order approximation (declared): the continuous-slowing-down range ignores range
 * straggling and scattering; materials other than standard rock are expressed as standard-rock-
 * equivalent opacity. Below the first row (37 g cm⁻²) the range is extrapolated as a power law of
 * momentum through the first two rows.
 */

export const OPACITY_TABLE_ID = "pdg2024-standard-rock-csda";
export const OPACITY_TABLE_VERSION = 1;

/** [T (MeV), p (MeV/c), CSDA range (g/cm²)] — PDG 2024, standard rock. */
export const STANDARD_ROCK_CSDA: readonly (readonly [number, number, number])[] = [
  [1.0e2, 1.764e2, 3.695e1],
  [1.4e2, 2.218e2, 5.878e1],
  [2.0e2, 2.868e2, 9.331e1],
  [3.0e2, 3.917e2, 1.523e2],
  [4.0e2, 4.945e2, 2.114e2],
  [5.0e2, 5.964e2, 2.7e2],
  [7.0e2, 7.987e2, 3.852e2],
  [1.0e3, 1.101e3, 5.534e2],
  [1.4e3, 1.502e3, 7.712e2],
  [2.0e3, 2.103e3, 1.088e3],
  [3.0e3, 3.104e3, 1.599e3],
  [4.0e3, 4.104e3, 2.095e3],
  [5.0e3, 5.105e3, 2.581e3],
  [7.0e3, 7.105e3, 3.531e3],
  [1.0e4, 1.011e4, 4.92e3],
  [1.4e4, 1.411e4, 6.724e3],
  [2.0e4, 2.011e4, 9.36e3],
  [3.0e4, 3.011e4, 1.362e4],
  [4.0e4, 4.011e4, 1.776e4],
  [5.0e4, 5.011e4, 2.18e4],
  [7.0e4, 7.011e4, 2.963e4],
  [1.0e5, 1.001e5, 4.084e4],
  [1.4e5, 1.401e5, 5.495e4],
  [2.0e5, 2.001e5, 7.459e4],
  [3.0e5, 3.001e5, 1.041e5],
  [4.0e5, 4.001e5, 1.302e5],
  [5.0e5, 5.001e5, 1.538e5],
  [7.0e5, 7.001e5, 1.948e5],
  [1.0e6, 1.0e6, 2.453e5],
  [2.0e6, 2.0e6, 3.617e5],
  [3.0e6, 3.0e6, 4.385e5],
  [5.0e6, 5.0e6, 5.416e5],
  [1.0e7, 1.0e7, 6.881e5],
];

/** Standard rock density (g cm⁻³). */
export const STANDARD_ROCK_DENSITY = 2.65;

const LN_P = STANDARD_ROCK_CSDA.map((r) => Math.log(r[1] / 1000));
const LN_X = STANDARD_ROCK_CSDA.map((r) => Math.log(r[2]));

/** Minimum momentum (GeV/c) to cross opacity X (g cm⁻², standard rock). X = 0 → 0. */
export function minimumMomentum(opacityGcm2: number): number {
  if (!(opacityGcm2 >= 0)) throw new RangeError("opacity must be a number ≥ 0");
  if (opacityGcm2 === 0) return 0;
  const lx = Math.log(opacityGcm2);
  const n = LN_X.length;
  let i: number;
  if (lx <= LN_X[0]!) i = 0;
  else if (lx >= LN_X[n - 1]!) i = n - 2;
  else {
    i = 0;
    while (LN_X[i + 1]! < lx) i++;
  }
  const f = (lx - LN_X[i]!) / (LN_X[i + 1]! - LN_X[i]!);
  return Math.exp(LN_P[i]! + f * (LN_P[i + 1]! - LN_P[i]!));
}

/** CSDA range (g cm⁻²) of a muon of momentum p (GeV/c) — the inverse of `minimumMomentum`. */
export function csdaRange(pGeV: number): number {
  if (!(pGeV > 0)) return 0;
  const lp = Math.log(pGeV);
  const n = LN_P.length;
  let i: number;
  if (lp <= LN_P[0]!) i = 0;
  else if (lp >= LN_P[n - 1]!) i = n - 2;
  else {
    i = 0;
    while (LN_P[i + 1]! < lp) i++;
  }
  const f = (lp - LN_P[i]!) / (LN_P[i + 1]! - LN_P[i]!);
  return Math.exp(LN_X[i]! + f * (LN_X[i + 1]! - LN_X[i]!));
}

/** Mean density (g cm⁻³) from opacity and an independently known path length (cm). */
export function meanDensity(opacityGcm2: number, pathLengthCm: number): number {
  if (!(pathLengthCm > 0)) throw new RangeError("path length must be positive");
  return opacityGcm2 / pathLengthCm;
}

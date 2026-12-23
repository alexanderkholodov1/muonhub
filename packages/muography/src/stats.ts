/**
 * Special functions and counting intervals used by the muography analysis (spec 0096 FR7, FR8).
 * Algorithms: Lanczos log-gamma; regularized incomplete beta by Lentz's continued fraction and
 * regularized incomplete gamma by series / continued fraction (Numerical Recipes, 3rd ed., §6.1,
 * §6.2, §6.4); inverses by bisection (monotone, robust, 1e-12 tolerance).
 */

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** ln Γ(x) for x > 0 (Lanczos, g = 7; relative error ~1e-15). */
export function lnGamma(x: number): number {
  if (!(x > 0)) throw new RangeError(`lnGamma needs x > 0, got ${x}`);
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const z = x - 1;
  let a = 0.99999999999980993;
  const t = z + 7.5;
  for (let i = 0; i < LANCZOS.length; i++) a += LANCZOS[i]! / (z + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 10_000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (!(a > 0 && b > 0)) throw new RangeError("incompleteBeta needs a, b > 0");
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lnFront = lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
  const front = Math.exp(lnFront);
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

/** Inverse of I_x(a, b) in x (bisection). */
export function inverseIncompleteBeta(p: number, a: number, b: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 200 && hi - lo > 1e-14; i++) {
    const mid = (lo + hi) / 2;
    if (incompleteBeta(mid, a, b) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Regularized lower incomplete gamma P(a, x). */
export function incompleteGammaP(a: number, x: number): number {
  return incompleteGamma(a, x, false);
}

/** P(a, x), or its complement Q(a, x) computed directly so that a tiny one is not lost in 1 − P. */
function incompleteGamma(a: number, x: number, upper: boolean): number {
  if (!(a > 0)) throw new RangeError("incompleteGammaP needs a > 0");
  if (x <= 0) return upper ? 1 : 0;
  const gln = lnGamma(a);
  if (x < a + 1) {
    let sum = 1 / a;
    let del = sum;
    let ap = a;
    for (let n = 0; n < 100_000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-16) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return upper ? 1 - p : p;
  }
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 100_000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  const q = Math.exp(-x + a * Math.log(x) - gln) * h;
  return upper ? q : 1 - q;
}

/** Survival function of the χ² distribution: P(χ²_ndf ≥ x). */
export function chiSquareSurvival(x: number, ndf: number): number {
  if (!(ndf > 0)) throw new RangeError("ndf must be positive");
  if (x <= 0) return 1;
  return incompleteGamma(ndf / 2, x / 2, true);
}

/** Standard normal quantile (Acklam's rational approximation refined by one Halley step). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError("normalQuantile needs 0 < p < 1");
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let x: number;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    x =
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  } else if (p <= 1 - pl) {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
      (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x =
      -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  // One Halley refinement step against the exact CDF.
  const e = 0.5 * (1 + erf(x / Math.SQRT2)) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** Error function via the regularized incomplete gamma: erf(x) = sign(x)·P(1/2, x²). */
export function erf(x: number): number {
  if (x === 0) return 0;
  const v = incompleteGammaP(0.5, x * x);
  return x > 0 ? v : -v;
}

export interface Interval {
  readonly lower: number;
  readonly upper: number;
  /** Central confidence level, e.g. 0.6827 or 0.95. */
  readonly cl: number;
}

const checkLevel = (cl: number): void => {
  if (!(cl > 0 && cl < 1)) throw new RangeError("a confidence level is in (0, 1), e.g. 0.6827");
};

/**
 * Clopper–Pearson ("exact") central interval for a binomial proportion with k successes in n
 * trials. Conservative: coverage ≥ cl for every true p. k = 0 gives lower 0; k = n gives upper 1.
 */
export function clopperPearson(k: number, n: number, cl = 0.6827): Interval {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n)
    throw new RangeError(`clopperPearson needs integers 0 ≤ k ≤ n, got k=${k}, n=${n}`);
  checkLevel(cl);
  if (n === 0) return { lower: 0, upper: 1, cl };
  const alpha = 1 - cl;
  const lower = k === 0 ? 0 : inverseIncompleteBeta(alpha / 2, k, n - k + 1);
  const upper = k === n ? 1 : inverseIncompleteBeta(1 - alpha / 2, k + 1, n - k);
  return { lower, upper, cl };
}

/**
 * Garwood (exact Poisson) central interval for an observed count n: the mean μ with
 * P(N ≥ n | μ) = α/2 and P(N ≤ n | μ) = α/2, via the χ² quantiles (by bisection on P).
 */
export function poissonInterval(n: number, cl = 0.6827): Interval {
  if (!Number.isInteger(n) || n < 0) throw new RangeError("poissonInterval needs a count n ≥ 0");
  checkLevel(cl);
  const alpha = 1 - cl;
  // P(N ≥ n | μ) = P(n, μ) (regularized lower gamma), increasing in μ.
  const solve = (target: number, f: (mu: number) => number): number => {
    let lo = 0;
    let hi = Math.max(10, n * 3 + 50);
    for (let i = 0; i < 200 && hi - lo > 1e-12 * Math.max(1, hi); i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) < target) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const lower = n === 0 ? 0 : solve(alpha / 2, (mu) => incompleteGammaP(n, mu));
  // P(N ≤ n | μ) = 1 − P(n + 1, μ), decreasing in μ: solve P(n + 1, μ) = 1 − α/2.
  const upper = solve(1 - alpha / 2, (mu) => incompleteGammaP(n + 1, mu));
  return { lower, upper, cl };
}

/** Gauss–Legendre nodes and weights on [−1, 1] (Newton iteration on P_n). */
export function gaussLegendre(n: number): { nodes: number[]; weights: number[] } {
  const nodes: number[] = new Array<number>(n);
  const weights: number[] = new Array<number>(n);
  const m = Math.floor((n + 1) / 2);
  for (let i = 0; i < m; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let pp = 0;
    for (let iter = 0; iter < 100; iter++) {
      let p1 = 1;
      let p2 = 0;
      for (let j = 0; j < n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = ((2 * j + 1) * z * p2 - j * p3) / (j + 1);
      }
      pp = (n * (z * p1 - p2)) / (z * z - 1);
      const z1 = z;
      z = z1 - p1 / pp;
      if (Math.abs(z - z1) < 1e-15) break;
    }
    nodes[i] = -z;
    nodes[n - 1 - i] = z;
    weights[i] = 2 / ((1 - z * z) * pp * pp);
    weights[n - 1 - i] = weights[i]!;
  }
  return { nodes, weights };
}

/** Central confidence levels used in reports. */
export const CL_1SIGMA = 0.6827;
export const CL_95 = 0.95;
export const CL_3SIGMA = 0.9973;

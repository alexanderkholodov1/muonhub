/**
 * Surrogate tests that preserve autocorrelation (SCI-09; spec 0097 FR8).
 *
 * Two time series that are each autocorrelated (diurnal cycles, pressure, drifts) show large sample
 * correlations by chance: the naive Pearson p-value assumes independent points and is far too small.
 * A surrogate test builds the null distribution from series that keep one input's autocorrelation
 * but break its association with the other:
 *
 *   - phase-randomized surrogate: same amplitude spectrum (hence the same periodogram and
 *     autocorrelation estimate) and mean, random Fourier phases. Valid for a stationary linear
 *     Gaussian process; the DC term (and the Nyquist term for even length) keeps its phase so the
 *     result is real. Any length: power-of-two FFT, otherwise Bluestein's chirp-z (exact DFT).
 *   - circular block bootstrap: blocks of `L` consecutive points (wrapping around) drawn with
 *     replacement. Keeps dependence up to lag ≈ L; the block-length rule is stated below.
 *
 * Every random draw comes from a caller-provided uniform generator in [0, 1) so tests and analyses
 * are reproducible (`createSeededRng`). No I/O.
 */

export type Uniform = () => number;

/** Mulberry32: a small, fast, seedable uniform generator in [0, 1). Not cryptographic. */
export function createSeededRng(seed: number): Uniform {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Discrete Fourier transform ─────────────────────────────────────────────────────────────────

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

/** In-place radix-2 FFT (forward: e^{-2πi jk/n}); the inverse divides by n. */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i] as number;
      re[i] = re[j] as number;
      re[j] = tr;
      const ti = im[i] as number;
      im[i] = im[j] as number;
      im[j] = ti;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = (sign * 2 * Math.PI) / len;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(step * k);
      const wi = Math.sin(step * k);
      for (let i = k; i < n; i += len) {
        const a = i + half;
        const xr = re[a] as number;
        const xi = im[a] as number;
        const vr = xr * wr - xi * wi;
        const vi = xr * wi + xi * wr;
        const ur = re[i] as number;
        const ui = im[i] as number;
        re[i] = ur + vr;
        im[i] = ui + vi;
        re[a] = ur - vr;
        im[a] = ui - vi;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] = (re[i] as number) / n;
      im[i] = (im[i] as number) / n;
    }
  }
}

/** Forward DFT of any length by Bluestein's algorithm (convolution through power-of-two FFTs). */
function bluestein(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let m = 1;
  while (m < 2 * n - 1) m <<= 1;
  // Chirp w_j = exp(−πi j²/n); j² is reduced modulo 2n to keep the angle exact.
  const cr = new Float64Array(n);
  const ci = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const angle = (Math.PI * ((j * j) % (2 * n))) / n;
    cr[j] = Math.cos(angle);
    ci[j] = -Math.sin(angle);
  }
  const ar = new Float64Array(m);
  const ai = new Float64Array(m);
  const br = new Float64Array(m);
  const bi = new Float64Array(m);
  for (let j = 0; j < n; j++) {
    const xr = re[j] as number;
    const xi = im[j] as number;
    const wr = cr[j] as number;
    const wi = ci[j] as number;
    ar[j] = xr * wr - xi * wi;
    ai[j] = xr * wi + xi * wr;
  }
  br[0] = cr[0] as number;
  bi[0] = -(ci[0] as number);
  for (let j = 1; j < n; j++) {
    br[j] = br[m - j] = cr[j] as number;
    bi[j] = bi[m - j] = -(ci[j] as number);
  }
  fftRadix2(ar, ai, false);
  fftRadix2(br, bi, false);
  for (let k = 0; k < m; k++) {
    const pr = (ar[k] as number) * (br[k] as number) - (ai[k] as number) * (bi[k] as number);
    const pi = (ar[k] as number) * (bi[k] as number) + (ai[k] as number) * (br[k] as number);
    ar[k] = pr;
    ai[k] = pi;
  }
  fftRadix2(ar, ai, true);
  for (let k = 0; k < n; k++) {
    const vr = ar[k] as number;
    const vi = ai[k] as number;
    const wr = cr[k] as number;
    const wi = ci[k] as number;
    re[k] = vr * wr - vi * wi;
    im[k] = vr * wi + vi * wr;
  }
}

/**
 * Discrete Fourier transform of any length, in place on copies: returns `{ re, im }`.
 * Forward: X_k = Σ_j x_j e^{−2πi jk/n}; inverse: x_j = (1/n) Σ_k X_k e^{+2πi jk/n}.
 */
export function dft(
  re: ArrayLike<number>,
  im: ArrayLike<number>,
  inverse = false,
): { re: Float64Array; im: Float64Array } {
  const n = re.length;
  if (im.length !== n) throw new RangeError("re and im must have the same length");
  const r = Float64Array.from(re);
  // The inverse is the conjugate of the forward transform of the conjugate, divided by n.
  const i = Float64Array.from(im, (v) => (inverse ? -v : v));
  if (n === 0) return { re: r, im: i };
  if (isPowerOfTwo(n)) fftRadix2(r, i, false);
  else bluestein(r, i);
  if (inverse) {
    for (let k = 0; k < n; k++) {
      r[k] = (r[k] as number) / n;
      i[k] = -(i[k] as number) / n;
    }
  }
  return { re: r, im: i };
}

/** Periodogram |X_k|² for k = 0 … ⌊n/2⌋ (unnormalized). */
export function periodogram(x: readonly number[]): number[] {
  const { re, im } = dft(x, new Float64Array(x.length));
  const out: number[] = [];
  for (let k = 0; k <= Math.floor(x.length / 2); k++) {
    out.push((re[k] as number) ** 2 + (im[k] as number) ** 2);
  }
  return out;
}

// ── Surrogates ─────────────────────────────────────────────────────────────────────────────────

function assertFinite(x: readonly number[], min: number): void {
  if (x.length < min) throw new RangeError(`a surrogate needs at least ${min} points`);
  for (const v of x) {
    if (!Number.isFinite(v)) throw new RangeError("surrogates need finite values (no gaps)");
  }
}

/**
 * Prepares phase-randomized surrogates of `x`: the forward transform is computed once; each call
 * of the returned function draws new phases and returns one real surrogate of the same length.
 */
export function createPhaseSurrogates(x: readonly number[]): (rng: Uniform) => number[] {
  assertFinite(x, 3);
  const n = x.length;
  const spectrum = dft(x, new Float64Array(n));
  const amp = new Float64Array(n);
  const phase = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const r = spectrum.re[k] as number;
    const i = spectrum.im[k] as number;
    amp[k] = Math.hypot(r, i);
    phase[k] = Math.atan2(i, r);
  }
  const half = Math.floor((n - 1) / 2);
  return (rng) => {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re[0] = spectrum.re[0] as number;
    if (n % 2 === 0) re[n / 2] = spectrum.re[n / 2] as number;
    for (let k = 1; k <= half; k++) {
      // Added to the series' own phase: with one seed for several series, how they relate is kept.
      const p = (phase[k] as number) + 2 * Math.PI * rng();
      const a = amp[k] as number;
      re[k] = a * Math.cos(p);
      im[k] = a * Math.sin(p);
      re[n - k] = re[k] as number;
      im[n - k] = -(im[k] as number);
    }
    return Array.from(dft(re, im, true).re);
  };
}

/** One phase-randomized surrogate of `x` (see `createPhaseSurrogates` for repeated draws). */
export function phaseRandomizedSurrogate(x: readonly number[], rng: Uniform): number[] {
  return createPhaseSurrogates(x)(rng);
}

/** Circular block bootstrap: blocks of `blockLength` consecutive points, wrapping, with replacement. */
export function circularBlockBootstrap(
  x: readonly number[],
  blockLength: number,
  rng: Uniform,
): number[] {
  assertFinite(x, 2);
  const n = x.length;
  if (!Number.isInteger(blockLength) || blockLength < 1 || blockLength > n) {
    throw new RangeError("block length must be an integer in [1, n]");
  }
  const out: number[] = [];
  while (out.length < n) {
    const start = Math.floor(rng() * n);
    for (let i = 0; i < blockLength && out.length < n; i++) {
      out.push(x[(start + i) % n] as number);
    }
  }
  return out;
}

/** Sample autocorrelation at `lag` (biased estimator, the usual one for correlograms). */
export function autocorrelation(x: readonly number[], lag: number): number {
  const n = x.length;
  if (lag < 0 || lag >= n) return Number.NaN;
  let m = 0;
  for (const v of x) m += v;
  m /= n;
  let den = 0;
  for (const v of x) den += (v - m) ** 2;
  if (den === 0) return Number.NaN;
  let num = 0;
  for (let i = lag; i < n; i++) num += ((x[i] as number) - m) * ((x[i - lag] as number) - m);
  return num / den;
}

/**
 * Block-length rule for the circular block bootstrap:
 *   L = max(⌈n^{1/3}⌉, 2·τ), where τ is the first lag at which the sample autocorrelation drops
 *   below 1/e (the e-folding time), capped at ⌊n/4⌋ (at least 1).
 * n^{1/3} is the classic rate for variance estimation (Künsch 1989; Politis & White 2004 refine
 * the constant); 2·τ makes sure a block spans the dependence of a strongly correlated series.
 */
export function blockLengthRule(x: readonly number[]): number {
  const n = x.length;
  const cap = Math.max(1, Math.floor(n / 4));
  let tau = cap;
  for (let lag = 1; lag < n; lag++) {
    const r = autocorrelation(x, lag);
    if (!(r >= 1 / Math.E)) {
      tau = lag;
      break;
    }
  }
  return Math.min(cap, Math.max(Math.ceil(Math.cbrt(n)), 2 * tau));
}

/** Pearson correlation; NaN when either series has zero variance or lengths differ / < 3. */
export function pearsonCorrelation(x: readonly number[], y: readonly number[]): number {
  const n = x.length;
  if (n !== y.length || n < 3) return Number.NaN;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i] as number;
    my += y[i] as number;
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (x[i] as number) - mx;
    const dy = (y[i] as number) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return Number.NaN;
  return sxy / Math.sqrt(sxx * syy);
}

export type SurrogateMethod =
  { readonly kind: "phase" } | { readonly kind: "block-bootstrap"; readonly blockLength: number };

export interface SurrogateTestOptions {
  /** Statistic of (x, y); the test is two-sided on |statistic|. */
  readonly statistic: (x: readonly number[], y: readonly number[]) => number;
  /** Surrogates are drawn of `x`; `y` stays fixed. */
  readonly method: SurrogateMethod;
  readonly count: number;
  readonly rng: Uniform;
}

export interface SurrogateTestResult {
  readonly observed: number;
  /** |statistic| of each surrogate, in draw order. */
  readonly nullDistribution: number[];
  /** (1 + #{|s| ≥ |observed|}) / (1 + count): never 0, exact for exchangeable surrogates. */
  readonly pValue: number;
  readonly method: SurrogateMethod;
  readonly count: number;
}

/** Makes the surrogate generator a method describes. */
export function surrogateGenerator(
  x: readonly number[],
  method: SurrogateMethod,
): (rng: Uniform) => number[] {
  if (method.kind === "phase") return createPhaseSurrogates(x);
  const { blockLength } = method;
  return (rng) => circularBlockBootstrap(x, blockLength, rng);
}

/** Two-sided surrogate test of the association between `x` and `y`. */
export function surrogateTest(
  x: readonly number[],
  y: readonly number[],
  o: SurrogateTestOptions,
): SurrogateTestResult {
  if (!Number.isInteger(o.count) || o.count < 1) throw new RangeError("count must be ≥ 1");
  const observed = o.statistic(x, y);
  if (!Number.isFinite(observed)) {
    // A statistic that cannot be computed is never reported as significant (nor as a p-value).
    return { observed, nullDistribution: [], pValue: Number.NaN, method: o.method, count: 0 };
  }
  const draw = surrogateGenerator(x, o.method);
  const nullDistribution: number[] = [];
  let extreme = 0;
  for (let s = 0; s < o.count; s++) {
    const v = Math.abs(o.statistic(draw(o.rng), y));
    nullDistribution.push(v);
    // A surrogate whose statistic cannot be computed is no evidence against the null.
    if (!(v < Math.abs(observed))) extreme += 1;
  }
  return {
    observed,
    nullDistribution,
    pValue: (1 + extreme) / (1 + o.count),
    method: o.method,
    count: o.count,
  };
}

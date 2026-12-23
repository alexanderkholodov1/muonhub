/**
 * Geometry and acceptance of assemblies (spec 0095 FR5; B-M3-01; THEORETICAL-FOUNDATION §2, §7).
 *
 * Plates are rectangles in 3D: centre (x, y, z) in cm with z the height, width along x, length
 * along y, tilted about the x axis by `tiltDeg` (0 = horizontal). For a pair of plates the étendue
 *
 *   G = ∫∫ |n₁·r̂| |n₂·r̂| / r² dA₁ dA₂            (cm²·sr, isotropic flux)
 *   G_cos² = ∫∫ (r̂_z)² |n₁·r̂| |n₂·r̂| / r² dA₁ dA₂  (cm²·sr, for I(θ) = I_v·cos²θ)
 *
 * is integrated by composite Gauss–Legendre quadrature (deterministic). For plates with the same
 * tilt the integrand depends only on r₂ − r₁, so the four integrals become two, with panels that
 * narrow towards the closest approach: exact down to plates that nearly touch. Tilted pairs refine
 * their panels with the distance and are refused when they cross or are too close to integrate. The expected rate of
 * particles crossing both plates is I_v·G_cos²; a single horizontal plate sees I_v·A·π/2. These
 * are geometric expectations (efficiency 1, straight tracks, no absorber), labelled as such.
 */
import { provenance, type Provenance } from "./provenance.js";

export interface Plate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly widthCm: number;
  readonly lengthCm: number;
  readonly tiltDeg?: number;
}

/** Gauss–Legendre nodes and weights on [−1, 1] (Newton on Pₙ). */
export function gaussLegendre(n: number): { nodes: number[]; weights: number[] } {
  if (!Number.isInteger(n) || n < 1) throw new RangeError("n must be a positive integer");
  const nodes: number[] = [];
  const weights: number[] = [];
  for (let i = 1; i <= n; i++) {
    let x = Math.cos((Math.PI * (i - 0.25)) / (n + 0.5));
    let dp = 0;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = x;
      for (let k = 2; k <= n; k++) {
        const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = p2;
      }
      const pn = n === 1 ? x : p1;
      const pm = n === 1 ? 1 : p0;
      dp = (n * (x * pn - pm)) / (x * x - 1);
      const dx = pn / dp;
      x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    nodes.push(x);
    weights.push(2 / ((1 - x * x) * dp * dp));
  }
  return { nodes, weights };
}

interface Sample {
  readonly p: readonly [number, number, number];
  readonly w: number;
}

function plateSamples(pl: Plate, order: number, panels: number): Sample[] {
  const { nodes, weights } = gaussLegendre(order);
  const t = ((pl.tiltDeg ?? 0) * Math.PI) / 180;
  // Local axes: u along x; v along y tilted about x.
  const v: [number, number, number] = [0, Math.cos(t), Math.sin(t)];
  const out: Sample[] = [];
  const axis = (len: number): { s: number; w: number }[] => {
    const pts: { s: number; w: number }[] = [];
    const h = len / panels;
    for (let p = 0; p < panels; p++) {
      const mid = -len / 2 + (p + 0.5) * h;
      nodes.forEach((x, i) =>
        pts.push({ s: mid + (x * h) / 2, w: ((weights[i] as number) * h) / 2 }),
      );
    }
    return pts;
  };
  for (const a of axis(pl.widthCm)) {
    for (const b of axis(pl.lengthCm)) {
      out.push({
        p: [pl.x + a.s, pl.y + b.s * v[1], pl.z + b.s * v[2]],
        w: a.w * b.w,
      });
    }
  }
  return out;
}

function normal(pl: Plate): [number, number, number] {
  const t = ((pl.tiltDeg ?? 0) * Math.PI) / 180;
  return [0, -Math.sin(t), Math.cos(t)];
}

export interface PairAcceptance {
  /** Isotropic étendue (cm²·sr). */
  readonly etendue: number;
  /** cos²θ-weighted étendue (cm²·sr): expected pair rate = I_v · etendueCos2. */
  readonly etendueCos2: number;
  readonly provenance: Provenance;
}

export interface QuadratureOptions {
  /** Gauss–Legendre order per panel. Default 8. */
  readonly order?: number;
  /** Panels per plate dimension. Default 3. */
  readonly panels?: number;
}

/** Nodes over [from, to] with panels cut at `cuts` and narrowing to `scale` around `centre`. */
function gradedNodes(
  from: number,
  to: number,
  cuts: readonly number[],
  centre: number,
  scale: number,
  order: number,
): { x: number; w: number }[] {
  const at = new Set<number>([from, to, ...cuts, centre]);
  for (let d = scale / 2; d < to - from; d *= 2) {
    at.add(centre - d);
    at.add(centre + d);
  }
  const edges = [...at].filter((x) => x >= from && x <= to).sort((p, q) => p - q);
  const { nodes, weights } = gaussLegendre(order);
  const out: { x: number; w: number }[] = [];
  for (let i = 1; i < edges.length; i++) {
    const lo = edges[i - 1] as number;
    const h = (edges[i] as number) - lo;
    if (h <= 0) continue;
    nodes.forEach((x, k) =>
      out.push({ x: lo + ((x + 1) * h) / 2, w: ((weights[k] as number) * h) / 2 }),
    );
  }
  return out;
}

/** Two plates with the same tilt, `h` apart along their normal, `du`, `dv` along their sides. */
function parallelAcceptance(a: Plate, b: Plate, order: number): { g: number; g2: number } {
  const t = ((a.tiltDeg ?? 0) * Math.PI) / 180;
  const du = b.x - a.x;
  const dv = (b.y - a.y) * Math.cos(t) + (b.z - a.z) * Math.sin(t);
  const h = Math.abs(-(b.y - a.y) * Math.sin(t) + (b.z - a.z) * Math.cos(t));
  const up = -(b.y - a.y) * Math.sin(t) + (b.z - a.z) * Math.cos(t);
  // Length of side a that has a partner on side b at this difference.
  const side = (wa: number, wb: number, d: number) => {
    const far = (wa + wb) / 2;
    const flat = Math.abs(wa - wb) / 2;
    return {
      from: d - far,
      to: d + far,
      cuts: [d - flat, d + flat],
      overlap: (x: number): number => Math.max(0, Math.min(wa, wb, far - Math.abs(x - d))),
    };
  };
  const u = side(a.widthCm, b.widthCm, du);
  const v = side(a.lengthCm, b.lengthCm, dv);
  if (h < 1e-9 * Math.max(a.widthCm, a.lengthCm)) {
    if (u.from < 0 && u.to > 0 && v.from < 0 && v.to > 0)
      throw new RangeError("the plates overlap: they need some distance between them");
    return { g: 0, g2: 0 };
  }
  const near = (s: { from: number; to: number }): number => Math.min(Math.max(0, s.from), s.to);
  const nu = gradedNodes(u.from, u.to, u.cuts, near(u), h, order);
  const nv = gradedNodes(v.from, v.to, v.cuts, near(v), h, order);
  let g = 0;
  let g2 = 0;
  for (const p of nu)
    for (const q of nv) {
      const r2 = p.x * p.x + q.x * q.x + h * h;
      const k = (p.w * q.w * u.overlap(p.x) * v.overlap(q.x) * h * h) / (r2 * r2);
      const dz = q.x * Math.sin(t) + up * Math.cos(t);
      g += k;
      g2 += (k * dz * dz) / r2;
    }
  return { g, g2 };
}

/** Whether plate `b` lies on both sides of the plane of `a`. */
function straddles(a: Plate, b: Plate): boolean {
  const n = normal(a);
  const t = ((b.tiltDeg ?? 0) * Math.PI) / 180;
  const side = [-1, 1].map(
    (s) =>
      n[1] * (b.y + (s * b.lengthCm * Math.cos(t)) / 2 - a.y) +
      n[2] * (b.z + (s * b.lengthCm * Math.sin(t)) / 2 - a.z),
  ) as [number, number];
  return side[0] * side[1] < 0;
}

const MAX_PANELS = 10;

export function pairAcceptance(a: Plate, b: Plate, opts: QuadratureOptions = {}): PairAcceptance {
  for (const p of [a, b]) {
    if (!(p.widthCm > 0 && p.lengthCm > 0)) throw new RangeError("plate sizes must be > 0");
  }
  const order = opts.order ?? 8;
  if ((a.tiltDeg ?? 0) === (b.tiltDeg ?? 0)) {
    const { g, g2 } = parallelAcceptance(a, b, order);
    return {
      etendue: g,
      etendueCos2: g2,
      provenance: provenance("pairAcceptance", { a, b, order, panels: "graded" }),
    };
  }
  let closest = Infinity;
  const coarseA = plateSamples(a, 4, 4);
  const coarseB = plateSamples(b, 4, 4);
  for (const p of coarseA)
    for (const q of coarseB)
      closest = Math.min(closest, Math.hypot(q.p[0] - p.p[0], q.p[1] - p.p[1], q.p[2] - p.p[2]));
  const largest = Math.max(a.widthCm, a.lengthCm, b.widthCm, b.lengthCm);
  const panels = Math.max(opts.panels ?? 3, Math.ceil(largest / closest));
  if ((straddles(a, b) && straddles(b, a)) || panels > MAX_PANELS)
    throw new RangeError("the plates cross or are too close together to compute their acceptance");
  const sa = plateSamples(a, order, panels);
  const sb = plateSamples(b, order, panels);
  const na = normal(a);
  const nb = normal(b);
  let g = 0;
  let g2 = 0;
  for (const p of sa) {
    for (const q of sb) {
      const dx = q.p[0] - p.p[0];
      const dy = q.p[1] - p.p[1];
      const dz = q.p[2] - p.p[2];
      const r2 = dx * dx + dy * dy + dz * dz;
      if (r2 === 0) continue;
      const r = Math.sqrt(r2);
      const c1 = Math.abs(na[0] * dx + na[1] * dy + na[2] * dz) / r;
      const c2 = Math.abs(nb[0] * dx + nb[1] * dy + nb[2] * dz) / r;
      const k = (p.w * q.w * c1 * c2) / r2;
      g += k;
      g2 += (k * dz * dz) / r2;
    }
  }
  return {
    etendue: g,
    etendueCos2: g2,
    provenance: provenance("pairAcceptance", { a, b, order, panels }),
  };
}

/**
 * View factor between two directly opposed, aligned, parallel rectangles a × b at distance d
 * (closed form, e.g. Howell's catalogue C-11). The isotropic étendue is G = π·a·b·F.
 */
export function opposedRectanglesViewFactor(a: number, b: number, d: number): number {
  if (!(a > 0 && b > 0 && d > 0)) throw new RangeError("a, b, d must be > 0");
  const X = a / d;
  const Y = b / d;
  const x1 = Math.sqrt(1 + X * X);
  const y1 = Math.sqrt(1 + Y * Y);
  return (
    (2 / (Math.PI * X * Y)) *
    (Math.log((x1 * y1) / Math.sqrt(1 + X * X + Y * Y)) +
      X * y1 * Math.atan(X / y1) +
      Y * x1 * Math.atan(Y / x1) -
      X * Math.atan(X) -
      Y * Math.atan(Y))
  );
}

/**
 * cos²θ-weighted acceptance of one plate for particles from the upper hemisphere, either face:
 * A·∫ cos²θ |n·ω| dΩ. Horizontal: A·π/2; vertical: A·π/4. Numeric (Gauss–Legendre on θ, φ).
 */
export function singleAcceptanceCos2(areaCm2: number, tiltDeg = 0, order = 32): number {
  if (!(areaCm2 > 0)) throw new RangeError("area must be > 0");
  const t = (tiltDeg * Math.PI) / 180;
  const n = [0, -Math.sin(t), Math.cos(t)] as const;
  const { nodes, weights } = gaussLegendre(order);
  let s = 0;
  for (let i = 0; i < order; i++) {
    const theta = ((nodes[i] as number) + 1) * (Math.PI / 4); // [0, π/2]
    const wt = (weights[i] as number) * (Math.PI / 4);
    // φ in four panels so the kinks of |n·ω| of horizontal and vertical plates fall on panel edges.
    for (let j = 0; j < 4 * order; j++) {
      const panel = Math.floor(j / order);
      const node = nodes[j % order] as number;
      const phi = (panel + (node + 1) / 2) * (Math.PI / 2);
      const wp = (weights[j % order] as number) * (Math.PI / 4);
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      const dot = Math.abs(n[1] * st * Math.sin(phi) + n[2] * ct);
      s += wt * wp * ct * ct * dot * st;
    }
  }
  return areaCm2 * s;
}

export interface FluxResult {
  /** s⁻¹·cm⁻². */
  readonly flux: number;
  readonly sigma: number;
  readonly provenance: Provenance;
}

/** Flux through the active area: N / (T_live · A), σ = √N / (T_live · A). */
export function fluxPerCm2(counts: number, liveS: number, areaCm2: number): FluxResult {
  if (!Number.isInteger(counts) || counts < 0)
    throw new RangeError("counts must be an integer ≥ 0");
  if (!(liveS > 0) || !(areaCm2 > 0)) throw new RangeError("liveS and areaCm2 must be > 0");
  return {
    flux: counts / (liveS * areaCm2),
    sigma: Math.sqrt(Math.max(counts, 1)) / (liveS * areaCm2),
    provenance: provenance("fluxPerCm2", { counts, liveS, areaCm2 }),
  };
}

export interface AssemblyExpectation {
  /** Expected true pair rate (s⁻¹) from the measured singles rate of the first plate. */
  readonly expectedPairRate: number;
  /** Fraction of the first plate's particles that also cross the second (geometric). */
  readonly geometricFraction: number;
  /** Expected accidental rate 2·τc·R₁·R₂ (s⁻¹). */
  readonly expectedAccidentalRate: number;
  /** I_v estimated from the first plate's singles rate (cm⁻²·s⁻¹·sr⁻¹). */
  readonly verticalIntensity: number;
  readonly acceptance: PairAcceptance;
  readonly provenance: Provenance;
}

/**
 * Expected rates of a stacked pair from the measured singles rates: I_v = R₁ / G₁(cos²), true pair
 * rate = I_v · G_pair(cos²), accidentals = 2·τc·R₁·R₂. Singles include noise triggers, so the
 * I_v estimate is an upper bound when noise is present.
 */
export function assemblyExpectation(
  a: Plate,
  b: Plate,
  singlesRate1PerS: number,
  singlesRate2PerS: number,
  halfWindowS: number,
  opts: QuadratureOptions = {},
): AssemblyExpectation {
  if (!(singlesRate1PerS >= 0 && singlesRate2PerS >= 0 && halfWindowS >= 0)) {
    throw new RangeError("rates and window must be ≥ 0");
  }
  const acceptance = pairAcceptance(a, b, opts);
  const g1 = singleAcceptanceCos2(a.widthCm * a.lengthCm, a.tiltDeg ?? 0);
  const iv = singlesRate1PerS / g1;
  return {
    expectedPairRate: iv * acceptance.etendueCos2,
    geometricFraction: acceptance.etendueCos2 / g1,
    expectedAccidentalRate: 2 * halfWindowS * singlesRate1PerS * singlesRate2PerS,
    verticalIntensity: iv,
    acceptance,
    provenance: provenance("assemblyExpectation", {
      singlesRate1PerS,
      singlesRate2PerS,
      halfWindowS,
    }),
  };
}

/**
 * Angular binning and acceptance (spec 0096 FR4, FR5).
 *
 * A direction bin is the strip offset (Δi, Δj) between the rear and the front station:
 * (2nx − 1)(2ny − 1) bins. For one pixel pair the count rate is
 *
 *   R = ∫∫ I(dir) · cosθ₁ cosθ₂ / r² dA₁ dA₂ = ∫∫ I(dir) · D² / r⁴ dA₁ dA₂,
 *
 * with D the lever arm and r the distance between the two points (parallel planes: cosθ = D/r).
 * The integrand depends only on the offset s = x₂ − x₁, so each 2D integral over the two strips
 * reduces **exactly** to a 1D integral with the triangular overlap weight (w − |s − Δi·pitch|)₊.
 * The 2D (sx, sy) integral is done by Gauss–Legendre on each half of each triangle (the integrand is
 * smooth there). The sum of the pure geometric factor over all bins is the étendue of two parallel
 * rectangles, checked against the view-factor closed form.
 */
import {
  leverArmCm,
  localToWorld,
  normalize,
  type TelescopeGeometry,
  type Vec3,
  zenithAzimuth,
} from "./geometry.js";
import { gaussLegendre } from "./stats.js";

export interface DirectionBin {
  readonly index: number;
  readonly di: number;
  readonly dj: number;
}

export function binCount(g: TelescopeGeometry): number {
  return (2 * g.nx - 1) * (2 * g.ny - 1);
}

export function binIndex(g: TelescopeGeometry, di: number, dj: number): number {
  if (Math.abs(di) > g.nx - 1 || Math.abs(dj) > g.ny - 1) return -1;
  return (di + g.nx - 1) * (2 * g.ny - 1) + (dj + g.ny - 1);
}

export function binFromIndex(g: TelescopeGeometry, index: number): DirectionBin {
  const cols = 2 * g.ny - 1;
  const di = Math.floor(index / cols) - (g.nx - 1);
  const dj = (index % cols) - (g.ny - 1);
  return { index, di, dj };
}

export function directionBins(g: TelescopeGeometry): DirectionBin[] {
  return Array.from({ length: binCount(g) }, (_, k) => binFromIndex(g, k));
}

export interface QuadraturePoint {
  /** Local offset direction (sx, sy, D), cm. */
  readonly local: Vec3;
  readonly world: Vec3;
  readonly cosZenith: number;
  /** Geometric weight of this point for ONE pixel pair (cm² sr). */
  readonly weight: number;
}

export interface BinQuadrature {
  readonly bin: DirectionBin;
  readonly points: readonly QuadraturePoint[];
  /** Number of pixel pairs with this offset. */
  readonly multiplicity: number;
  /** Étendue of one pixel pair (cm² sr). */
  readonly pairEtendue: number;
  /** Étendue of the bin, all pairs, efficiencies 1 (cm² sr). */
  readonly etendue: number;
}

function triangleNodes(centre: number, half: number, order: number): { s: number; w: number }[] {
  const { nodes, weights } = gaussLegendre(order);
  const out: { s: number; w: number }[] = [];
  for (const [lo, hi] of [
    [centre - half, centre],
    [centre, centre + half],
  ] as const) {
    const mid = (lo + hi) / 2;
    const rad = (hi - lo) / 2;
    for (let k = 0; k < order; k++) {
      const s = mid + rad * nodes[k]!;
      out.push({ s, w: weights[k]! * rad * Math.max(0, half - Math.abs(s - centre)) });
    }
  }
  return out;
}

/** Quadrature of one direction bin (order = Gauss–Legendre points per half-triangle). */
export function binQuadrature(g: TelescopeGeometry, bin: DirectionBin, order = 8): BinQuadrature {
  if (g.stationZCm.length > 2 && g.stripWidthCm < g.pitchCm) {
    // A track between two strips of a middle station is lost, and this integral would count it.
    throw new RangeError("the acceptance of three or more stations with gaps is not modelled");
  }
  const d = leverArmCm(g);
  const wx = triangleNodes(bin.di * g.pitchCm, g.stripWidthCm, order);
  const wy = triangleNodes(bin.dj * g.pitchCm, g.stripWidthCm, order);
  const points: QuadraturePoint[] = [];
  let pair = 0;
  for (const a of wx) {
    for (const b of wy) {
      const r2 = a.s * a.s + b.s * b.s + d * d;
      const weight = (a.w * b.w * d * d) / (r2 * r2);
      const local: Vec3 = [a.s, b.s, d];
      const world = localToWorld(g.pointing, local);
      points.push({ local, world, cosZenith: world[2], weight });
      pair += weight;
    }
  }
  const multiplicity = (g.nx - Math.abs(bin.di)) * (g.ny - Math.abs(bin.dj));
  return { bin, points, multiplicity, pairEtendue: pair, etendue: pair * multiplicity };
}

/** Quadratures of every bin. */
export function allBinQuadratures(g: TelescopeGeometry, order = 8): BinQuadrature[] {
  return directionBins(g).map((b) => binQuadrature(g, b, order));
}

/** Per-channel detection efficiencies, indexed like the channel map; absent → 1. */
export type ChannelEfficiencies = readonly number[] | undefined;

function stripEfficiency(
  g: TelescopeGeometry,
  eff: ChannelEfficiencies,
): (station: number, axis: "x" | "y", strip: number) => number {
  if (eff === undefined) return () => 1;
  const lookup = new Map<string, number>();
  g.channelMap.forEach((c, ch) => lookup.set(`${c.station}:${c.axis}:${c.strip}`, eff[ch] ?? 1));
  return (s, a, i) => lookup.get(`${s}:${a}:${i}`) ?? 1;
}

/**
 * Σ over the pixel pairs of a bin of the product of the strip efficiencies of every station
 * crossed. Middle stations use the strip at the linearly interpolated position (first order).
 * With all efficiencies 1 this equals the multiplicity.
 */
export function pairEfficiencySum(
  g: TelescopeGeometry,
  bin: DirectionBin,
  eff: ChannelEfficiencies,
): number {
  const e = stripEfficiency(g, eff);
  const last = g.stationZCm.length - 1;
  const z0 = g.stationZCm[0]!;
  const lever = leverArmCm(g);
  let sum = 0;
  for (let i1 = 0; i1 < g.nx; i1++) {
    const i2 = i1 + bin.di;
    if (i2 < 0 || i2 >= g.nx) continue;
    for (let j1 = 0; j1 < g.ny; j1++) {
      const j2 = j1 + bin.dj;
      if (j2 < 0 || j2 >= g.ny) continue;
      let p = 1;
      for (let s = 0; s <= last; s++) {
        const f = (g.stationZCm[s]! - z0) / lever;
        const i = Math.round(i1 + f * bin.di);
        const j = Math.round(j1 + f * bin.dj);
        p *= e(s, "x", i) * e(s, "y", j);
      }
      sum += p;
    }
  }
  return sum;
}

/**
 * View factor between two identical, parallel, directly opposed rectangles a × b at distance c
 * (radiation-transfer configuration factor; J. R. Howell, "A Catalog of Radiation Heat Transfer
 * Configuration Factors", C-11). Étendue of the pair = π · a · b · F.
 */
export function parallelRectanglesViewFactor(a: number, b: number, c: number): number {
  const x = a / c;
  const y = b / c;
  const x2 = 1 + x * x;
  const y2 = 1 + y * y;
  return (
    (2 / (Math.PI * x * y)) *
    (Math.log(Math.sqrt((x2 * y2) / (x2 + y2 - 1))) +
      x * Math.sqrt(y2) * Math.atan(x / Math.sqrt(y2)) +
      y * Math.sqrt(x2) * Math.atan(y / Math.sqrt(x2)) -
      x * Math.atan(x) -
      y * Math.atan(y))
  );
}

export interface BinDirection {
  readonly zenithDeg: number;
  readonly azimuthDeg: number;
  /** RMS angular distance (deg) of the weighted directions from the mean direction. */
  readonly spreadDeg: number;
  /** Mean local tangents (sx/D, sy/D). */
  readonly tanX: number;
  readonly tanY: number;
}

/** Weighted mean direction of a bin; `intensity(cosZenith)` weights the points (default 1). */
export function binDirection(
  q: BinQuadrature,
  intensity: (point: QuadraturePoint) => number = () => 1,
): BinDirection {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let tx = 0;
  let ty = 0;
  let wsum = 0;
  const ws = q.points.map((p) => p.weight * intensity(p));
  q.points.forEach((p, k) => {
    const w = ws[k]!;
    sx += w * p.world[0];
    sy += w * p.world[1];
    sz += w * p.world[2];
    tx += (w * p.local[0]) / p.local[2];
    ty += (w * p.local[1]) / p.local[2];
    wsum += w;
  });
  const mean = normalize([sx, sy, sz]);
  let v = 0;
  q.points.forEach((p, k) => {
    const c = Math.max(
      -1,
      Math.min(1, p.world[0] * mean[0] + p.world[1] * mean[1] + p.world[2] * mean[2]),
    );
    const a = Math.acos(c);
    v += ws[k]! * a * a;
  });
  const za = zenithAzimuth(mean);
  return {
    zenithDeg: za.zenithDeg,
    azimuthDeg: za.azimuthDeg,
    spreadDeg: (Math.sqrt(v / wsum) * 180) / Math.PI,
    tanX: tx / wsum,
    tanY: ty / wsum,
  };
}

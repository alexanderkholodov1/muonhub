/**
 * Seeded hit-level Monte Carlo of a muon telescope (spec 0096 FR13; the physics core of simulator
 * tier 2). Synthetic data only — never mixed with real data.
 *
 * Generation (no acceptance formula is used, so the analysis is checked against an independent
 * path):
 * 1. Candidate muons arrive as a Poisson process on the **front plane** of area A, with local
 *    directions inside the cone that can still reach the rear plane, density ∝ cosα dΩ, at rate
 *    λ = A · I_max · π sin²α_max; each candidate is kept with probability Φ(>p₀, θ)/I_max (thinning),
 *    which yields a Poisson process with the true rate A ∫ Φ(>p₀, θ) cosα dΩ.
 *    Muons that cross one station only are not generated: single-station rates are understated.
 * 2. The track is propagated straight to every station; a strip fires when the crossing point is
 *    on its sensitive width, with the strip's efficiency; a neighbour fires by crosstalk.
 * 3. An optional target with an opacity map X(direction) absorbs the muon with probability
 *    1 − Φ(> p(X + X_det), θ)/Φ(> p(X_det), θ) (CSDA, first order) — the per-track equivalent of
 *    sampling the momentum and comparing it with the CSDA threshold.
 * 4. Uncorrelated noise hits at a per-channel rate; timestamps with Gaussian jitter, quantized to
 *    the device clock resolution.
 */
import { binIndex } from "./acceptance.js";
import type { Hit } from "./events.js";
import { DEFAULT_DETECTOR_OPACITY } from "./expected.js";
import type { IntegralFluxTable } from "./flux.js";
import {
  localToWorld,
  stripAt,
  type DirectionPoint,
  type TelescopeGeometry,
  type Vec3,
} from "./geometry.js";
import { minimumMomentum } from "./opacity.js";
import type { OpacityField } from "./transmission.js";

export interface UniformSource {
  uniform(): number;
}

/**
 * Small seeded generator for this package's tests and validation: sfc32 (Chris Doty-Humphrey's
 * Small Fast Counter) seeded through SplitMix32; 32-bit integer operations only, so results are
 * identical on every platform.
 */
export class SeededRandom implements UniformSource {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  private spare: number | null = null;

  constructor(seed: number) {
    let s = seed >>> 0;
    const next = (): number => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = next();
    for (let i = 0; i < 12; i++) this.nextUint32();
  }

  nextUint32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) >>> 0;
    this.c = (this.c + t) >>> 0;
    return t >>> 0;
  }

  /** Uniform on (0, 1). */
  uniform(): number {
    return (this.nextUint32() + 0.5) / 4_294_967_296;
  }

  normal(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    const r = Math.sqrt(-2 * Math.log(this.uniform()));
    const t = 2 * Math.PI * this.uniform();
    this.spare = r * Math.sin(t);
    return r * Math.cos(t);
  }

  exponential(rate: number): number {
    return -Math.log(this.uniform()) / rate;
  }
}

function normalOf(rng: UniformSource): number {
  const r = Math.sqrt(-2 * Math.log(rng.uniform()));
  return r * Math.cos(2 * Math.PI * rng.uniform());
}

export interface McConfig {
  readonly geometry: TelescopeGeometry;
  readonly table: IntegralFluxTable;
  readonly durationS: number;
  readonly startUs?: number;
  readonly detectorOpacityGcm2?: number;
  /** Per-channel efficiency (index = channel); absent → 1. */
  readonly efficiencies?: readonly number[];
  /** Probability that a neighbouring strip also fires. */
  readonly crosstalk?: number;
  /** Uncorrelated noise per channel (Hz). */
  readonly noiseRateHz?: number;
  /** Gaussian time jitter of each hit (µs, 1σ). */
  readonly jitterUs?: number;
  /** Device clock resolution (µs); hit times are rounded to it. 0 = no rounding. */
  readonly resolutionUs?: number;
  /** Optional target (opacity along each direction, g cm⁻² standard rock). */
  readonly target?: OpacityField;
  /** Keep one truth record per muon that crossed both end stations geometrically. */
  readonly keepTruthTracks?: boolean;
}

export interface TruthTrack {
  readonly tUs: number;
  readonly bin: number;
  readonly survived: boolean;
}

export interface McTruth {
  readonly durationS: number;
  /** Muons generated on the front plane (after thinning). */
  readonly muons: number;
  /** Per bin: muons geometrically crossing both end stations (before target, before efficiency). */
  readonly geometricBins: number[];
  /** Per bin: those that also survived the target. */
  readonly survivingBins: number[];
  readonly absorbed: number;
  readonly noiseHits: number;
  readonly tracks?: TruthTrack[];
  readonly generationRatePerS: number;
}

export interface McResult {
  readonly hits: Hit[];
  readonly truth: McTruth;
}

/** Simulate hits (sorted by device time) and the ground truth kept apart. */
export function simulateTelescope(cfg: McConfig, rng: UniformSource): McResult {
  const g = cfg.geometry;
  const xDet = cfg.detectorOpacityGcm2 ?? DEFAULT_DETECTOR_OPACITY;
  const p0 = minimumMomentum(xDet);
  const lx = g.nx * g.pitchCm;
  const ly = g.ny * g.pitchCm;
  const zs = g.stationZCm;
  const ns = zs.length;
  const zFront = zs[ns - 1]!;
  const lever = zFront - zs[0]!;
  const tanMax = Math.hypot(lx, ly) / lever;
  const cosMax = 1 / Math.sqrt(1 + tanMax * tanMax);
  const sin2Max = 1 - cosMax * cosMax;
  const intensity = (world: Vec3): number => cfg.table.above(p0, world[2]);

  // I_max over the cone (scan) with a safety margin.
  let iMax = 0;
  for (let a = 0; a <= 40; a++) {
    for (let b = 0; b < 72; b++) {
      const al = Math.acos(1 - (a / 40) * (1 - cosMax));
      const ph = (b / 72) * 2 * Math.PI;
      const w = localToWorld(g.pointing, [
        Math.sin(al) * Math.cos(ph),
        Math.sin(al) * Math.sin(ph),
        Math.cos(al),
      ]);
      iMax = Math.max(iMax, intensity(w));
    }
  }
  iMax *= 1.05;
  const lambda = lx * ly * iMax * Math.PI * sin2Max;

  const nb = (2 * g.nx - 1) * (2 * g.ny - 1);
  const geometricBins = new Array<number>(nb).fill(0);
  const survivingBins = new Array<number>(nb).fill(0);
  const truthTracks: TruthTrack[] = [];
  const hits: Hit[] = [];
  const channelOf = new Map<string, number>();
  g.channelMap.forEach((c, ch) => channelOf.set(`${c.station}:${c.axis}:${c.strip}`, ch));
  const eff = (ch: number): number => cfg.efficiencies?.[ch] ?? 1;
  const crosstalk = cfg.crosstalk ?? 0;
  const jitter = cfg.jitterUs ?? 0.02;
  const res = cfg.resolutionUs ?? 1;
  const start = cfg.startUs ?? 0;
  const quant = (t: number): number => (res > 0 ? Math.round(t / res) * res : t);
  const durationUs = cfg.durationS * 1e6;

  const fire = (station: number, axis: "x" | "y", strip: number, n: number, tUs: number): void => {
    const ch = channelOf.get(`${station}:${axis}:${strip}`);
    if (ch === undefined) return;
    if (rng.uniform() >= eff(ch)) return;
    const amp = Math.max(1, Math.round(400 + 80 * normalOf(rng)));
    hits.push({ channel: ch, tUs: quant(tUs + jitter * normalOf(rng)), amplitude: amp });
    if (crosstalk > 0 && rng.uniform() < crosstalk) {
      const side = rng.uniform() < 0.5 ? -1 : 1;
      const nbStrip = strip + side >= 0 && strip + side < n ? strip + side : strip - side;
      const nch = channelOf.get(`${station}:${axis}:${nbStrip}`);
      if (nch !== undefined)
        hits.push({
          channel: nch,
          tUs: quant(tUs + jitter * normalOf(rng)),
          amplitude: Math.max(1, Math.round(amp * 0.25)),
        });
    }
  };

  let muons = 0;
  let absorbed = 0;
  let t = 0;
  for (;;) {
    t += (-Math.log(rng.uniform()) / lambda) * 1e6;
    if (t >= durationUs) break;
    const cosA = Math.sqrt(1 - rng.uniform() * sin2Max);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const ph = 2 * Math.PI * rng.uniform();
    const local: Vec3 = [sinA * Math.cos(ph), sinA * Math.sin(ph), cosA];
    const world = localToWorld(g.pointing, local);
    const iDir = intensity(world);
    if (iDir > iMax) throw new Error("internal: intensity above the thinning bound");
    if (rng.uniform() * iMax >= iDir) continue;
    muons++;
    const xf = (rng.uniform() - 0.5) * lx;
    const yf = (rng.uniform() - 0.5) * ly;
    const tx = local[0] / local[2];
    const ty = local[1] / local[2];
    const crossings = zs.map((z) => {
      const x = xf - (zFront - z) * tx;
      const y = yf - (zFront - z) * ty;
      return [
        stripAt(x, g.nx, g.pitchCm, g.stripWidthCm),
        stripAt(y, g.ny, g.pitchCm, g.stripWidthCm),
      ] as const;
    });
    const tUs = start + t;
    const rear = crossings[0]!;
    const front = crossings[ns - 1]!;
    const geometric = rear[0] >= 0 && rear[1] >= 0 && front[0] >= 0 && front[1] >= 0;
    const bin = geometric ? binIndex(g, front[0] - rear[0], front[1] - rear[1]) : -1;
    let survived = true;
    if (cfg.target !== undefined) {
      const point: DirectionPoint = { local, world, cosZenith: world[2] };
      const x = typeof cfg.target === "number" ? cfg.target : cfg.target(point);
      if (x > 0) {
        const pass = cfg.table.above(minimumMomentum(x + xDet), world[2]) / iDir;
        survived = rng.uniform() < pass;
      }
    }
    if (geometric) {
      geometricBins[bin]!++;
      if (survived) survivingBins[bin]!++;
      if (cfg.keepTruthTracks === true) truthTracks.push({ tUs, bin, survived });
    }
    if (!survived) {
      absorbed++;
      continue;
    }
    crossings.forEach(([i, j], s) => {
      if (i >= 0) fire(s, "x", i, g.nx, tUs);
      if (j >= 0) fire(s, "y", j, g.ny, tUs);
    });
  }

  let noiseHits = 0;
  const noise = cfg.noiseRateHz ?? 0;
  if (noise > 0) {
    const total = noise * g.channelMap.length;
    let tn = 0;
    for (;;) {
      tn += (-Math.log(rng.uniform()) / total) * 1e6;
      if (tn >= durationUs) break;
      const ch = Math.min(g.channelMap.length - 1, Math.floor(rng.uniform() * g.channelMap.length));
      hits.push({
        channel: ch,
        tUs: quant(start + tn),
        amplitude: Math.max(1, Math.round(60 + 20 * normalOf(rng))),
      });
      noiseHits++;
    }
  }
  hits.sort((a, b) => a.tUs - b.tUs);
  return {
    hits,
    truth: {
      durationS: cfg.durationS,
      muons,
      geometricBins,
      survivingBins,
      absorbed,
      noiseHits,
      ...(cfg.keepTruthTracks === true ? { tracks: truthTracks } : {}),
      generationRatePerS: lambda,
    },
  };
}

/**
 * A rectangular block in the local image: opacity `inside` where the local tangents fall inside
 * [x0, x1] × [y0, y1], `outside` elsewhere (g cm⁻², standard rock). A planted map for validation.
 */
export function blockTarget(
  tanX: readonly [number, number],
  tanY: readonly [number, number],
  inside: number,
  outside: number,
): (p: DirectionPoint) => number {
  return (p) => {
    const tx = p.local[0] / p.local[2];
    const ty = p.local[1] / p.local[2];
    return tx >= tanX[0] && tx <= tanX[1] && ty >= tanY[0] && ty <= tanY[1] ? inside : outside;
  };
}

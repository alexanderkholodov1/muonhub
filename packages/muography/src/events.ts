/**
 * Event building, clusters, accepted hit patterns and tracks (spec 0096 FR2, FR3; backlog B-MU-03).
 *
 * Hits carry the **device clock** in microseconds: host time has millisecond USB jitter and is
 * never used for coincidences. Events are built with a start-anchored window: an event opens at
 * the first unassigned hit and takes every hit within `windowUs` of it. Two stations then end up in
 * one event when their hits are within ±windowUs of each other, which is the coincidence condition
 * of the pairwise accidental estimate 2·τc·R₁·R₂ with τc = windowUs.
 *
 * Classification of an event (every event is counted in exactly one class):
 * - `track`: every station has exactly one X and one Y cluster of size ≤ maxClusterSize;
 * - `ambiguous`: every station has X and Y, at least one with several clusters (resolved to a track
 *   only by the `bestChi2` policy with ≥ 3 stations);
 * - `wideCluster`: a cluster larger than maxClusterSize where the pattern is otherwise complete;
 * - `incomplete`: at least one station lacks X or Y (singles, noise, muons outside the acceptance).
 */
import { binIndex } from "./acceptance.js";
import {
  leverArmCm,
  localToWorld,
  stripCentreCm,
  type Axis,
  type TelescopeGeometry,
  type Vec3,
  zenithAzimuth,
} from "./geometry.js";

export interface Hit {
  readonly channel: number;
  /** Device clock, microseconds (integer or fractional). */
  readonly tUs: number;
  /** Pulse amplitude in device units (ADC); used only to choose the leading strip. */
  readonly amplitude: number;
}

export interface Cluster {
  readonly station: number;
  readonly axis: Axis;
  readonly strips: readonly number[];
  /** The strip with the largest amplitude. */
  readonly leading: number;
  readonly tUs: number;
}

export type PatternPolicy = "reject" | "bestChi2";

export interface ReconstructionConfig {
  /** Coincidence / event window τc (µs). */
  readonly windowUs: number;
  readonly maxClusterSize: number;
  readonly ambiguity: PatternPolicy;
  /** Largest residual (in strips) allowed at middle stations (≥ 3 stations). */
  readonly maxResidualStrips: number;
}

/** Version of this reconstruction; carried in the provenance of every derived count. */
export const RECONSTRUCTION_VERSION = 1;

export const DEFAULT_RECONSTRUCTION: ReconstructionConfig = {
  windowUs: 1,
  maxClusterSize: 2,
  ambiguity: "reject",
  maxResidualStrips: 1,
};

export interface Track {
  /** Leading strip per station: [i, j]. */
  readonly strips: readonly (readonly [number, number])[];
  readonly di: number;
  readonly dj: number;
  readonly bin: number;
  readonly local: Vec3;
  readonly zenithDeg: number;
  readonly azimuthDeg: number;
  /** Event time = earliest hit (µs, device clock). */
  readonly tUs: number;
  readonly chi2: number;
}

export type EventClass = "track" | "ambiguous" | "wideCluster" | "incomplete";

export interface BuiltEvent {
  readonly tUs: number;
  readonly hits: readonly Hit[];
  readonly kind: EventClass;
  readonly track?: Track;
  /** Stations with at least one X and one Y hit (station-level singles). */
  readonly stationsXY: readonly number[];
}

/** Group time-sorted hits into events (start-anchored window). Unknown channels are ignored. */
export function groupHits(hits: readonly Hit[], windowUs: number): Hit[][] {
  const out: Hit[][] = [];
  let current: Hit[] = [];
  let start = -Infinity;
  for (const h of hits) {
    if (h.tUs - start > windowUs) {
      if (current.length > 0) out.push(current);
      current = [h];
      start = h.tUs;
    } else current.push(h);
  }
  if (current.length > 0) out.push(current);
  return out;
}

/** Clusters of adjacent strips per station and axis. */
export function clusterHits(g: TelescopeGeometry, hits: readonly Hit[]): Cluster[] {
  const groups = new Map<string, Map<number, { amp: number; t: number }>>();
  for (const h of hits) {
    const c = g.channelMap[h.channel];
    if (c === undefined) continue;
    const key = `${c.station}:${c.axis}`;
    let m = groups.get(key);
    if (m === undefined) groups.set(key, (m = new Map()));
    const prev = m.get(c.strip);
    if (prev === undefined || h.amplitude > prev.amp)
      m.set(c.strip, { amp: h.amplitude, t: Math.min(h.tUs, prev?.t ?? Infinity) });
  }
  const clusters: Cluster[] = [];
  for (const [key, m] of groups) {
    const [s, axis] = key.split(":") as [string, Axis];
    const strips = [...m.keys()].sort((a, b) => a - b);
    let run: number[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      let leading = run[0]!;
      let t = Infinity;
      for (const k of run) {
        const v = m.get(k)!;
        if (v.amp > m.get(leading)!.amp) leading = k;
        t = Math.min(t, v.t);
      }
      clusters.push({ station: Number(s), axis, strips: run, leading, tUs: t });
      run = [];
    };
    for (const k of strips) {
      if (run.length > 0 && k !== run[run.length - 1]! + 1) flush();
      run.push(k);
    }
    flush();
  }
  return clusters;
}

/** Straight-line fit through station positions; returns direction offsets and χ² in strip units. */
export function fitTrack(
  g: TelescopeGeometry,
  strips: readonly (readonly [number, number])[],
): { local: Vec3; chi2: number; maxResidualStrips: number } {
  const z = g.stationZCm;
  const n = strips.length;
  const xs = strips.map(([i]) => stripCentreCm(i, g.nx, g.pitchCm));
  const ys = strips.map(([, j]) => stripCentreCm(j, g.ny, g.pitchCm));
  const zm = z.reduce((a, b) => a + b, 0) / n;
  const fit = (v: number[]): { slope: number; res: number[] } => {
    const vm = v.reduce((a, b) => a + b, 0) / n;
    let sxz = 0;
    let szz = 0;
    for (let k = 0; k < n; k++) {
      sxz += (z[k]! - zm) * (v[k]! - vm);
      szz += (z[k]! - zm) ** 2;
    }
    const slope = sxz / szz;
    return { slope, res: v.map((x, k) => x - (vm + slope * (z[k]! - zm))) };
  };
  const fx = fit(xs);
  const fy = fit(ys);
  // Variance of a uniform position within a strip: pitch²/12.
  const sigma2 = (g.pitchCm * g.pitchCm) / 12;
  let chi2 = 0;
  let maxRes = 0;
  for (let k = 0; k < n; k++) {
    chi2 += (fx.res[k]! ** 2 + fy.res[k]! ** 2) / sigma2;
    maxRes = Math.max(maxRes, Math.abs(fx.res[k]!) / g.pitchCm, Math.abs(fy.res[k]!) / g.pitchCm);
  }
  const lever = leverArmCm(g);
  return { local: [fx.slope * lever, fy.slope * lever, lever], chi2, maxResidualStrips: maxRes };
}

function makeTrack(
  g: TelescopeGeometry,
  strips: readonly (readonly [number, number])[],
  tUs: number,
): Track & { maxResidualStrips: number } {
  const last = strips.length - 1;
  const di = strips[last]![0] - strips[0]![0];
  const dj = strips[last]![1] - strips[0]![1];
  const f = fitTrack(g, strips);
  // Bin by the end-station offsets; direction from the end stations (exact for 2 stations).
  const local: Vec3 = [di * g.pitchCm, dj * g.pitchCm, leverArmCm(g)];
  const za = zenithAzimuth(localToWorld(g.pointing, local));
  return {
    strips,
    di,
    dj,
    bin: binIndex(g, di, dj),
    local,
    zenithDeg: za.zenithDeg,
    azimuthDeg: za.azimuthDeg,
    tUs,
    chi2: f.chi2,
    maxResidualStrips: f.maxResidualStrips,
  };
}

function cartesian<T>(lists: readonly (readonly T[])[]): T[][] {
  let acc: T[][] = [[]];
  for (const l of lists) {
    const next: T[][] = [];
    for (const a of acc) for (const x of l) next.push([...a, x]);
    acc = next;
    if (acc.length > 4096) break;
  }
  return acc;
}

/** Classify one group of hits. */
export function classifyEvent(
  g: TelescopeGeometry,
  hits: readonly Hit[],
  cfg: ReconstructionConfig = DEFAULT_RECONSTRUCTION,
): BuiltEvent {
  const tUs = hits.reduce((m, h) => Math.min(m, h.tUs), Infinity);
  const ns = g.stationZCm.length;
  // Fast path (most groups are single noise hits): station X/Y presence before any clustering.
  const presence = new Array<number>(ns).fill(0);
  for (const h of hits) {
    const c = g.channelMap[h.channel];
    if (c !== undefined) presence[c.station] = presence[c.station]! | (c.axis === "x" ? 1 : 2);
  }
  if (presence.some((m) => m !== 3)) {
    const stationsXY = presence.flatMap((m, s) => (m === 3 ? [s] : []));
    return { tUs, hits, kind: "incomplete", stationsXY };
  }
  const clusters = clusterHits(g, hits);
  const per = Array.from({ length: ns }, () => ({ x: [] as Cluster[], y: [] as Cluster[] }));
  for (const c of clusters) per[c.station]![c.axis].push(c);
  const stationsXY = per.flatMap((p, s) => (p.x.length > 0 && p.y.length > 0 ? [s] : []));
  if (stationsXY.length < ns) return { tUs, hits, kind: "incomplete", stationsXY };
  const single = per.every((p) => p.x.length === 1 && p.y.length === 1);
  if (single) {
    const wide = per.some(
      (p) =>
        p.x[0]!.strips.length > cfg.maxClusterSize || p.y[0]!.strips.length > cfg.maxClusterSize,
    );
    if (wide) return { tUs, hits, kind: "wideCluster", stationsXY };
    const strips = per.map((p) => [p.x[0]!.leading, p.y[0]!.leading] as const);
    const track = makeTrack(g, strips, tUs);
    if (ns >= 3 && track.maxResidualStrips > cfg.maxResidualStrips)
      return { tUs, hits, kind: "ambiguous", stationsXY };
    return { tUs, hits, kind: "track", track, stationsXY };
  }
  if (cfg.ambiguity === "bestChi2" && ns >= 3) {
    const options = per.map((p) => {
      const xs = p.x.filter((c) => c.strips.length <= cfg.maxClusterSize).map((c) => c.leading);
      const ys = p.y.filter((c) => c.strips.length <= cfg.maxClusterSize).map((c) => c.leading);
      return xs.flatMap((i) => ys.map((j) => [i, j] as const));
    });
    const combos = cartesian(options);
    let best: (Track & { maxResidualStrips: number }) | null = null;
    let secondChi2 = Infinity;
    for (const combo of combos) {
      if (combo.length !== ns) continue;
      const t = makeTrack(g, combo, tUs);
      if (best === null || t.chi2 < best.chi2) {
        if (best !== null) secondChi2 = best.chi2;
        best = t;
      } else secondChi2 = Math.min(secondChi2, t.chi2);
    }
    // Resolved only when the best candidate is unique and consistent.
    if (best !== null && best.maxResidualStrips <= cfg.maxResidualStrips && secondChi2 > best.chi2)
      return { tUs, hits, kind: "track", track: best, stationsXY };
  }
  return { tUs, hits, kind: "ambiguous", stationsXY };
}

/** Build and classify every event of a time-sorted hit list. */
export function buildEvents(
  g: TelescopeGeometry,
  hits: readonly Hit[],
  cfg: ReconstructionConfig = DEFAULT_RECONSTRUCTION,
): BuiltEvent[] {
  for (let k = 1; k < hits.length; k++)
    if (hits[k]!.tUs < hits[k - 1]!.tUs) throw new RangeError("hits must be sorted by time");
  return groupHits(hits, cfg.windowUs).map((h) => classifyEvent(g, h, cfg));
}

export interface EventTally {
  readonly track: number;
  readonly ambiguous: number;
  readonly wideCluster: number;
  readonly incomplete: number;
  /** Station-level XY singles per station. */
  readonly stationSingles: readonly number[];
  /** Tracks per direction bin. */
  readonly binCounts: readonly number[];
}

export function tallyEvents(g: TelescopeGeometry, events: readonly BuiltEvent[]): EventTally {
  const bins = new Array<number>((2 * g.nx - 1) * (2 * g.ny - 1)).fill(0);
  const singles = new Array<number>(g.stationZCm.length).fill(0);
  const t = { track: 0, ambiguous: 0, wideCluster: 0, incomplete: 0 };
  for (const e of events) {
    t[e.kind]++;
    for (const s of e.stationsXY) singles[s]!++;
    if (e.track !== undefined && e.track.bin >= 0) bins[e.track.bin]!++;
  }
  return { ...t, stationSingles: singles, binCounts: bins };
}

/** Sort hits by device time (stable). */
export function sortHits(hits: readonly Hit[]): Hit[] {
  return [...hits].sort((a, b) => a.tUs - b.tUs);
}

/**
 * Hits of the front station shifted by `offsetUs` (time-offset background method): with an offset
 * far beyond τc no true coincidence survives, so the tracks that remain are accidental.
 */
export function shiftStation(
  g: TelescopeGeometry,
  hits: readonly Hit[],
  station: number,
  offsetUs: number,
): Hit[] {
  return sortHits(
    hits.map((h) =>
      g.channelMap[h.channel]?.station === station ? { ...h, tUs: h.tUs + offsetUs } : h,
    ),
  );
}

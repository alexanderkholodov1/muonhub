/**
 * Telescope geometry (spec 0096 FR1).
 *
 * A muon telescope is two or more tracking **stations** stacked along its axis. Each station has
 * `nx` strips measuring the local x coordinate and `ny` strips measuring y. Station 0 is the rear
 * one; the last station is the front one, nearest the sky or the target. Positions are in cm.
 *
 * Frames:
 * - **World** is East–North–Up (ENU). Zenith θ is measured from Up; azimuth φ from geographic north
 *   toward east.
 * - **Local**: w is the telescope axis (rear → front, i.e. toward where the muons come from),
 *   v is "up" in the image (the component of Up perpendicular to w), u = v × w completes a
 *   right-handed frame (u × v = w). Seen from the detector looking along w, +u points left.
 *
 * A direction is always the unit vector **toward the muon's origin** (opposite to its motion).
 */

export type Axis = "x" | "y";

export interface ChannelAssignment {
  readonly station: number;
  readonly axis: Axis;
  readonly strip: number;
}

export interface TelescopeGeometry {
  /** Free label, e.g. "usfq-muograph-assumed". */
  readonly label: string;
  readonly nx: number;
  readonly ny: number;
  /** Centre-to-centre strip distance (cm). */
  readonly pitchCm: number;
  /** Sensitive width of one strip (cm), ≤ pitch (a gap when smaller). */
  readonly stripWidthCm: number;
  /** Station positions along the axis (cm), strictly ascending: rear first, front last. */
  readonly stationZCm: readonly number[];
  readonly pointing: { readonly zenithDeg: number; readonly azimuthDeg: number };
  /** Index = device channel number. */
  readonly channelMap: readonly ChannelAssignment[];
}

export type Vec3 = readonly [number, number, number];

const DEG = Math.PI / 180;

/** Channel map in the assumed order: for each station, X strips 0…nx−1 then Y strips 0…ny−1. */
export function defaultChannelMap(stations: number, nx: number, ny: number): ChannelAssignment[] {
  const map: ChannelAssignment[] = [];
  for (let s = 0; s < stations; s++) {
    for (let i = 0; i < nx; i++) map.push({ station: s, axis: "x", strip: i });
    for (let j = 0; j < ny; j++) map.push({ station: s, axis: "y", strip: j });
  }
  return map;
}

/**
 * The planned USFQ muograph (≈ 20 channels = 2 stations × (5 X + 5 Y) strips). Pitch, width and
 * separation are **assumptions** (`unverified`) until the real instrument is measured.
 */
export function plannedMuograph(
  pointing: { zenithDeg: number; azimuthDeg: number } = { zenithDeg: 0, azimuthDeg: 0 },
): TelescopeGeometry {
  return {
    label: "usfq-muograph-assumed",
    nx: 5,
    ny: 5,
    pitchCm: 5,
    stripWidthCm: 5,
    stationZCm: [0, 50],
    pointing,
    channelMap: defaultChannelMap(2, 5, 5),
  };
}

export function validateGeometry(g: TelescopeGeometry): void {
  const problems: string[] = [];
  if (
    ![g.pitchCm, g.stripWidthCm, ...g.stationZCm, ...Object.values(g.pointing)].every(
      Number.isFinite,
    )
  )
    problems.push("every length and angle must be a finite number");
  if (!Number.isInteger(g.nx) || g.nx < 1) problems.push("nx must be a positive integer");
  if (!Number.isInteger(g.ny) || g.ny < 1) problems.push("ny must be a positive integer");
  if (!(g.pitchCm > 0)) problems.push("pitchCm must be positive");
  if (!(g.stripWidthCm > 0) || g.stripWidthCm > g.pitchCm)
    problems.push("stripWidthCm must be in (0, pitchCm]");
  if (g.stationZCm.length < 2) problems.push("at least two stations are needed");
  for (let k = 1; k < g.stationZCm.length; k++) {
    if (!(g.stationZCm[k]! > g.stationZCm[k - 1]!))
      problems.push("stationZCm must be strictly ascending");
  }
  if (!(g.pointing.zenithDeg >= 0 && g.pointing.zenithDeg <= 180))
    problems.push("pointing zenith must be in [0, 180]");
  if (!(g.pointing.azimuthDeg >= 0 && g.pointing.azimuthDeg < 360))
    problems.push("pointing azimuth must be in [0, 360)");
  if (
    new Set(g.channelMap.map((c) => `${c.station}${c.axis}${c.strip}`)).size < g.channelMap.length
  )
    problems.push("two channels are assigned to the same strip");
  for (const c of g.channelMap) {
    const n = c.axis === "x" ? g.nx : g.ny;
    if (c.station < 0 || c.station >= g.stationZCm.length || c.strip < 0 || c.strip >= n) {
      problems.push(`channel assignment out of range: ${JSON.stringify(c)}`);
      break;
    }
  }
  if (problems.length > 0)
    throw new RangeError(`invalid telescope geometry: ${problems.join("; ")}`);
}

/** Lever arm: distance between the rear and the front station (cm). */
export function leverArmCm(g: TelescopeGeometry): number {
  return g.stationZCm[g.stationZCm.length - 1]! - g.stationZCm[0]!;
}

/** Centre of strip `index` (cm) for a plane of `n` strips. */
export function stripCentreCm(index: number, n: number, pitchCm: number): number {
  return (index - (n - 1) / 2) * pitchCm;
}

/** Strip index at coordinate `x` (cm), or −1 when outside the plane or in a gap. */
export function stripAt(x: number, n: number, pitchCm: number, widthCm: number): number {
  const half = (n * pitchCm) / 2;
  if (x < -half || x >= half) return -1;
  const i = Math.floor((x + half) / pitchCm);
  const offset = x - stripCentreCm(i, n, pitchCm);
  return Math.abs(offset) <= widthCm / 2 ? i : -1;
}

/** Local frame (u, v, w) expressed in world ENU for a pointing. */
export function localFrame(pointing: { zenithDeg: number; azimuthDeg: number }): {
  u: Vec3;
  v: Vec3;
  w: Vec3;
} {
  const t = pointing.zenithDeg * DEG;
  const p = pointing.azimuthDeg * DEG;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const cp = Math.cos(p);
  const sp = Math.sin(p);
  const w: Vec3 = [st * sp, st * cp, ct];
  const v: Vec3 = [-ct * sp, -ct * cp, st];
  const u: Vec3 = [-cp, sp, 0];
  return { u, v, w };
}

export function normalize(d: Vec3): Vec3 {
  const n = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** Local direction (any length) → world unit direction. */
export function localToWorld(pointing: TelescopeGeometry["pointing"], local: Vec3): Vec3 {
  const { u, v, w } = localFrame(pointing);
  const d = normalize(local);
  return normalize([
    d[0] * u[0] + d[1] * v[0] + d[2] * w[0],
    d[0] * u[1] + d[1] * v[1] + d[2] * w[1],
    d[0] * u[2] + d[1] * v[2] + d[2] * w[2],
  ]);
}

/** World unit direction → local unit direction. */
export function worldToLocal(pointing: TelescopeGeometry["pointing"], world: Vec3): Vec3 {
  const { u, v, w } = localFrame(pointing);
  const d = normalize(world);
  const dot = (a: Vec3): number => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  return [dot(u), dot(v), dot(w)];
}

/** Zenith and azimuth (degrees) of a world direction; azimuth in [0, 360). */
export function zenithAzimuth(world: Vec3): { zenithDeg: number; azimuthDeg: number } {
  const d = normalize(world);
  const zenithDeg = Math.acos(Math.max(-1, Math.min(1, d[2]))) / DEG;
  let azimuthDeg = Math.atan2(d[0], d[1]) / DEG;
  if (azimuthDeg < 0) azimuthDeg += 360;
  return { zenithDeg, azimuthDeg };
}

/** World direction from zenith and azimuth (degrees). */
export function directionFromAngles(zenithDeg: number, azimuthDeg: number): Vec3 {
  const t = zenithDeg * DEG;
  const p = azimuthDeg * DEG;
  return [Math.sin(t) * Math.sin(p), Math.sin(t) * Math.cos(p), Math.cos(t)];
}

/** A stable short hash of the geometry (FNV-1a over its canonical JSON), for provenance. */
export function geometryHash(g: TelescopeGeometry): string {
  const canonical = JSON.stringify([
    g.nx,
    g.ny,
    g.pitchCm,
    g.stripWidthCm,
    g.stationZCm,
    g.pointing.zenithDeg,
    g.pointing.azimuthDeg,
    g.channelMap.map((c) => [c.station, c.axis, c.strip]),
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** A direction as seen by the telescope: local (any length), world unit vector, cos zenith. */
export interface DirectionPoint {
  readonly local: Vec3;
  readonly world: Vec3;
  readonly cosZenith: number;
}

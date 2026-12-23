/**
 * Muography hours to exposures (spec 0096 FR16, FR19). An uploaded hour carries the whole geometry
 * that made it, so its acceptance can be computed again; the hash proves that it is the same one.
 * Hours are added only when everything that shapes their counts is equal: geometry and pointing,
 * reconstruction version and settings, and whether they are synthetic.
 */
import {
  geometryHash,
  validateGeometry,
  type ChannelAssignment,
  type TelescopeGeometry,
} from "./geometry.js";

/** A muography hour document (structurally the `MuographyHour` contract). */
export interface MuographyHourLike {
  readonly sessionId: string;
  readonly hourStart: number;
  readonly liveMs: number;
  readonly binning: { readonly nx: number; readonly ny: number };
  readonly counts: readonly number[];
  readonly quality: {
    readonly planeHits: readonly number[];
    readonly offsetTracks: number;
    readonly offsetCount: number;
  };
  readonly provenance: {
    readonly reconstructionVersion: number;
    readonly geometryHash: string;
    readonly geometryLabel: string;
    readonly pitchCm: number;
    readonly stripWidthCm: number;
    readonly stationZCm: readonly number[];
    readonly channelMap: readonly string[];
    readonly pointing: { readonly zenithDeg: number; readonly azimuthDeg: number };
    readonly windowUs: number;
    readonly maxClusterSize: number;
    readonly ambiguity: string;
    readonly maxResidualStrips: number;
  };
  readonly synthetic?: boolean | undefined;
}

/** Channel map as text, one entry per device channel: station, axis, strip ("0x3"). */
export function encodeChannelMap(map: readonly ChannelAssignment[]): string[] {
  return map.map((c) => `${c.station}${c.axis}${c.strip}`);
}

export function decodeChannelMap(entries: readonly string[]): ChannelAssignment[] {
  return entries.map((e) => {
    const m = /^(\d)([xy])(\d{1,2})$/.exec(e);
    if (m === null) throw new RangeError(`not a channel assignment: ${e}`);
    return { station: Number(m[1]), axis: m[2] as "x" | "y", strip: Number(m[3]) };
  });
}

/** The telescope of an hour. Throws when the stated geometry is not the one that was hashed. */
export function geometryOfHour(h: MuographyHourLike): TelescopeGeometry {
  const p = h.provenance;
  const g: TelescopeGeometry = {
    label: p.geometryLabel,
    nx: h.binning.nx,
    ny: h.binning.ny,
    pitchCm: p.pitchCm,
    stripWidthCm: p.stripWidthCm,
    stationZCm: p.stationZCm,
    pointing: p.pointing,
    channelMap: decodeChannelMap(p.channelMap),
  };
  validateGeometry(g);
  if (geometryHash(g) !== p.geometryHash)
    throw new RangeError("the geometry of the hour does not match its hash");
  return g;
}

export interface HourGroup {
  /** Equal for hours that may be added or compared. */
  readonly key: string;
  readonly geometry: TelescopeGeometry;
  readonly synthetic: boolean;
  readonly counts: readonly number[];
  readonly liveS: number;
  readonly planeHits: readonly number[];
  /** Accidental tracks expected in `counts` (time-offset method); null when not measured. */
  readonly accidentalTracks: number | null;
  readonly hours: number;
}

/**
 * Adds hours that may be added, one group per telescope and reconstruction, the longest live time
 * first. An hour given twice counts once; one whose geometry cannot be trusted is left out.
 */
export function combineHours(hours: readonly MuographyHourLike[]): {
  readonly groups: HourGroup[];
  readonly unreadable: number;
} {
  const groups = new Map<
    string,
    {
      key: string;
      geometry: TelescopeGeometry;
      synthetic: boolean;
      counts: number[];
      liveS: number;
      planeHits: number[];
      accidentalTracks: number | null;
      hours: number;
    }
  >();
  const seen = new Set<string>();
  let unreadable = 0;
  for (const h of hours) {
    const id = hourId(h);
    if (seen.has(id)) continue;
    seen.add(id);
    const p = h.provenance;
    const synthetic = h.synthetic === true;
    const key = JSON.stringify([
      p.geometryHash,
      p.reconstructionVersion,
      p.windowUs,
      p.maxClusterSize,
      p.ambiguity,
      p.maxResidualStrips,
      synthetic,
    ]);
    let group = groups.get(key);
    if (group === undefined) {
      let geometry: TelescopeGeometry;
      try {
        geometry = geometryOfHour(h);
      } catch {
        unreadable += 1;
        continue;
      }
      group = {
        key,
        geometry,
        synthetic,
        counts: h.counts.map(() => 0),
        liveS: 0,
        planeHits: h.quality.planeHits.map(() => 0),
        accidentalTracks: 0,
        hours: 0,
      };
      groups.set(key, group);
    }
    const { counts, planeHits } = group;
    if (h.counts.length !== counts.length || h.quality.planeHits.length !== planeHits.length) {
      unreadable += 1;
      continue;
    }
    h.counts.forEach((c, i) => (counts[i]! += c));
    h.quality.planeHits.forEach((c, i) => (planeHits[i]! += c));
    group.liveS += h.liveMs / 1000;
    group.hours += 1;
    group.accidentalTracks =
      group.accidentalTracks === null || h.quality.offsetCount === 0
        ? null
        : group.accidentalTracks + h.quality.offsetTracks / h.quality.offsetCount;
  }
  return { groups: [...groups.values()].sort((a, b) => b.liveS - a.liveS), unreadable };
}

const hourId = (h: MuographyHourLike): string => `${h.hourStart}_${h.sessionId}`;

/** Hours in both periods. A track counted as sky and as target pulls the transmission to 1. */
export function sharedHours(
  a: readonly MuographyHourLike[],
  b: readonly MuographyHourLike[],
): number {
  const ids = new Set(a.map(hourId));
  return new Set(b.map(hourId).filter((id) => ids.has(id))).size;
}

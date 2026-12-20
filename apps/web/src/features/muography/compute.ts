/**
 * Muography computations of the web page (spec 0096 FR19), pure: exposures from a stream's hours or
 * from the virtual muograph, the open-sky comparison against the acceptance-folded flux model, and
 * transmission and opacity per direction bin with their intervals. Raw hits exist only in the
 * simulation; a real stream's hours carry counts per bin and per plane.
 */
import type { v2 } from "@muonhub/shared";
import {
  DEFAULT_DETECTOR_OPACITY,
  DEFAULT_RECONSTRUCTION,
  IntegralFluxTable,
  USFQ_SITE,
  allBinQuadratures,
  binFromIndex,
  buildEvents,
  compareOpenSky,
  defaultChannelMap,
  feasibility,
  foldOpenSky,
  invertOpacity,
  plannedMuograph,
  sortHits,
  stripCentreCm,
  tallyEvents,
  transmissionRatio,
  type FeasibilityReport,
  type OpenSkyComparison,
  type OpacityResult,
  type TelescopeGeometry,
  type TransmissionResult,
} from "@muonhub/muography";
import { simulateMuograph } from "@muonhub/simulator";

/** What one period (open sky or target) contributes: tracks per bin over a live time. */
export interface Exposure {
  readonly counts: readonly number[];
  readonly liveS: number;
  /** Hits per plane: station 0 X, station 0 Y, station 1 X, … */
  readonly planeHits: readonly number[];
  /** Hits per strip, per plane (simulation only). */
  readonly stripHits?: readonly (readonly number[])[];
  readonly hours: number;
}

/** A reconstructed track for the side views: strip centres (cm) and heights per station. */
export interface SideTrack {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

let cachedTable: IntegralFluxTable | null = null;
/** The integral flux table at the laboratory's altitude (built once, ~0.1 s). */
export function fluxTable(): IntegralFluxTable {
  if (cachedTable === null) cachedTable = new IntegralFluxTable(USFQ_SITE);
  return cachedTable;
}

/**
 * The telescope geometry stated in an hour's provenance. Strip width equal to the pitch and evenly
 * spaced stations are assumptions of the muograph's assumed format (spec 0096 FR14).
 */
export function geometryOfHour(h: v2.MuographyHour): TelescopeGeometry {
  const p = h.provenance;
  const stationZCm = Array.from(
    { length: p.stations },
    (_, s) => (s * p.leverArmCm) / (p.stations - 1),
  );
  return {
    label: p.geometryLabel,
    nx: h.binning.nx,
    ny: h.binning.ny,
    pitchCm: p.pitchCm,
    stripWidthCm: p.pitchCm,
    stationZCm,
    pointing: p.pointing,
    channelMap: defaultChannelMap(p.stations, h.binning.nx, h.binning.ny),
  };
}

/** Sums hours of one geometry; hours with another geometry hash are left out and counted. */
export function sumHours(hours: readonly v2.MuographyHour[]): {
  exposure: Exposure | null;
  geometry: TelescopeGeometry | null;
  skippedOtherGeometry: number;
} {
  const first = hours[0];
  if (first === undefined) return { exposure: null, geometry: null, skippedOtherGeometry: 0 };
  const hash = first.provenance.geometryHash;
  const counts = new Array<number>(first.counts.length).fill(0);
  const planeHits = new Array<number>(first.quality.planeHits.length).fill(0);
  let liveMs = 0;
  let used = 0;
  let skipped = 0;
  for (const h of hours) {
    if (h.provenance.geometryHash !== hash || h.counts.length !== counts.length) {
      skipped += 1;
      continue;
    }
    h.counts.forEach((c, i) => (counts[i]! += c));
    h.quality.planeHits.forEach((c, i) => {
      if (i < planeHits.length) planeHits[i]! += c;
    });
    liveMs += h.liveMs;
    used += 1;
  }
  return {
    exposure: { counts, liveS: liveMs / 1000, planeHits, hours: used },
    geometry: geometryOfHour(first),
    skippedOtherGeometry: skipped,
  };
}

/** One simulated period of the virtual muograph, reconstructed as the agent would. */
export function simulateExposure(o: {
  seed: number;
  hours: number;
  targetOpacity: number | null;
  geometry?: TelescopeGeometry;
  maxTracks?: number;
}): { exposure: Exposure; tracks: SideTrack[] } {
  const geometry = o.geometry ?? plannedMuograph();
  const sim = simulateMuograph({
    seed: o.seed,
    startMs: 0,
    durationS: o.hours * 3600,
    geometry,
    ...(o.targetOpacity === null ? {} : { target: o.targetOpacity }),
  });
  const hits = sortHits(sim.hits);
  const events = buildEvents(geometry, hits, DEFAULT_RECONSTRUCTION);
  const tally = tallyEvents(geometry, events);
  const planes = geometry.stationZCm.length * 2;
  const planeHits = new Array<number>(planes).fill(0);
  const stripHits = Array.from({ length: planes }, (_, p) =>
    new Array<number>(p % 2 === 0 ? geometry.nx : geometry.ny).fill(0),
  );
  for (const h of hits) {
    const c = geometry.channelMap[h.channel];
    if (c === undefined) continue;
    const plane = c.station * 2 + (c.axis === "x" ? 0 : 1);
    planeHits[plane]! += 1;
    stripHits[plane]![c.strip]! += 1;
  }
  const tracks: SideTrack[] = [];
  const max = o.maxTracks ?? 30;
  for (const e of events) {
    if (tracks.length >= max) break;
    if (e.track === undefined) continue;
    tracks.push({
      x: e.track.strips.map(([i]) => stripCentreCm(i, geometry.nx, geometry.pitchCm)),
      y: e.track.strips.map(([, j]) => stripCentreCm(j, geometry.ny, geometry.pitchCm)),
    });
  }
  return {
    exposure: {
      counts: tally.binCounts,
      liveS: o.hours * 3600,
      planeHits,
      stripHits,
      hours: o.hours,
    },
    tracks,
  };
}

export interface BinResult {
  readonly index: number;
  readonly di: number;
  readonly dj: number;
  readonly zenithDeg: number;
  readonly expectedRatePerS: number;
  readonly observedRatePerS: number;
  readonly transmission: TransmissionResult | null;
  readonly opacity: OpacityResult | null;
}

export interface Analysis {
  readonly geometry: TelescopeGeometry;
  readonly bins: readonly BinResult[];
  readonly openSky: OpenSkyComparison;
  readonly expectedTotalPerS: number;
}

/**
 * Open sky against the model, and (with a target period) transmission T = rate_target / rate_sky
 * with Clopper–Pearson intervals and the first-order opacity in standard rock.
 */
export function analyse(
  geometry: TelescopeGeometry,
  sky: Exposure,
  target: Exposure | null,
): Analysis {
  const table = fluxTable();
  const fold = foldOpenSky(geometry, table);
  const quads = allBinQuadratures(geometry, 6);
  const expectedCounts = fold.bins.map((b) => b.rate * sky.liveS);
  const openSky = compareOpenSky(sky.counts, expectedCounts);
  const bins = fold.bins.map((b, i): BinResult => {
    const nSky = sky.counts[i] ?? 0;
    let transmission: TransmissionResult | null = null;
    let opacity: OpacityResult | null = null;
    if (target !== null && target.liveS > 0 && sky.liveS > 0 && b.rate > 0) {
      transmission = transmissionRatio(target.counts[i] ?? 0, target.liveS, nSky, sky.liveS);
      const q = quads[i];
      if (q !== undefined && nSky > 0)
        opacity = invertOpacity(q, table, transmission, DEFAULT_DETECTOR_OPACITY);
    }
    const { di, dj } = binFromIndex(geometry, i);
    return {
      index: i,
      di,
      dj,
      zenithDeg: b.direction.zenithDeg,
      expectedRatePerS: b.rate,
      observedRatePerS: sky.liveS > 0 ? nSky / sky.liveS : 0,
      transmission,
      opacity,
    };
  });
  return { geometry, bins, openSky, expectedTotalPerS: fold.totalRate };
}

/** Exposure needed per bin for a target opacity and a relative precision on T. */
export function feasibilityFor(
  geometry: TelescopeGeometry,
  targetOpacity: number,
  relativePrecision: number,
): FeasibilityReport {
  return feasibility({
    geometry,
    table: fluxTable(),
    target: targetOpacity,
    relativePrecision,
  });
}

/** Rows × columns of the direction-bin grid (Δi rows, Δj columns), in bin-index order. */
export function gridShape(g: TelescopeGeometry): { rows: number; cols: number } {
  return { rows: 2 * g.nx - 1, cols: 2 * g.ny - 1 };
}

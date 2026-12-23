/**
 * Muography computations of the web page (spec 0096 FR19), pure: exposures from a stream's hours or
 * from the virtual muograph, the open-sky comparison against the acceptance-folded flux model, and
 * transmission and opacity per direction bin with their intervals. Raw hits exist only in the
 * simulation; a real stream's hours carry counts per bin and per plane.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { dayStart } from "../dashboard/days.js";
import {
  DEFAULT_DETECTOR_OPACITY,
  DEFAULT_RECONSTRUCTION,
  IntegralFluxTable,
  USFQ_SITE,
  allBinQuadratures,
  binFromIndex,
  buildEvents,
  compareOpenSky,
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
  combineHours,
  sharedHours,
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
  /** Accidental tracks expected in `counts`; null when they were not measured. */
  readonly accidentalTracks: number | null;
}

/** A reconstructed track for the side views: strip centres (cm) and heights per station. */
export interface SideTrack {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

const HOUR_MS = 3_600_000;
let cachedTable: IntegralFluxTable | null = null;
/** The integral flux table at the laboratory's altitude (built once, ~0.1 s). */
export function fluxTable(): IntegralFluxTable {
  if (cachedTable === null) cachedTable = new IntegralFluxTable(USFQ_SITE);
  return cachedTable;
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
      accidentalTracks: null,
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
      if (q !== undefined)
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

/** Both exposures and what they give, from the simulator or from a stream's stored hours. */
export interface Shown {
  readonly analysis: Analysis;
  readonly sky: Exposure;
  readonly target: Exposure | null;
  readonly tracks: readonly SideTrack[] | null;
  readonly synthetic: boolean;
  /** Hours left out: of another telescope setup than the one shown. */
  readonly skipped: number;
}

export const trackCount = (e: Exposure): number => e.counts.reduce((a, b) => a + b, 0);

/** Percentage of the tracks expected by chance; null when it is not known or there are none. */
export function accidentalPercent(e: Exposure): number | null {
  const tracks = trackCount(e);
  return e.accidentalTracks === null || tracks === 0 ? null : (100 * e.accidentalTracks) / tracks;
}

export function simulateBoth(o: {
  readonly seed: number;
  readonly skyHours: number;
  readonly targetHours: number;
  readonly opacity: number;
}): Shown {
  const clamp = (h: number): number => Math.min(6, Math.max(0.25, h));
  const sky = simulateExposure({ seed: o.seed, hours: clamp(o.skyHours), targetOpacity: null });
  const target = simulateExposure({
    seed: o.seed + 1,
    hours: clamp(o.targetHours),
    targetOpacity: Math.max(0, o.opacity),
  });
  return {
    analysis: analyse(plannedMuograph(), sky.exposure, target.exposure),
    sky: sky.exposure,
    target: target.exposure,
    tracks: sky.tracks,
    synthetic: true,
    skipped: 0,
  };
}

/** The stream's hours of two local days and those between them; none when they are not dates in order. */
export async function readMuographyDays(
  provider: Pick<dp.DataProviderV2, "listMuographyHours">,
  streamId: string,
  from: string,
  to: string,
): Promise<v2.MuographyHour[]> {
  const a = dayStart(from);
  const b = dayStart(to);
  if (a === null || b === null || b < a) return [];
  const fromHour = Math.floor(a / HOUR_MS) * HOUR_MS;
  const toHour = Math.floor((b + 24 * HOUR_MS) / HOUR_MS) * HOUR_MS;
  const out: v2.MuographyHour[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: v2.MuographyHour[]; nextCursor: string | null } =
      await provider.listMuographyHours(streamId, fromHour, toHour, { limit: 200, cursor });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out;
}

/** Open sky against target, or why not: hours used in both, or no hours of open sky. */
export function analyseHours(
  skyHours: readonly v2.MuographyHour[],
  targetHours: readonly v2.MuographyHour[],
):
  | Shown
  | { readonly problem: "overlap"; readonly shared: number }
  | { readonly problem: "no-hours" } {
  const shared = sharedHours(skyHours, targetHours);
  if (shared > 0) return { problem: "overlap", shared };
  // The telescope with the longest open sky, and the target hours it measured.
  const sky = combineHours(skyHours).groups[0];
  if (sky === undefined) return { problem: "no-hours" };
  const target = combineHours(targetHours).groups.find((g) => g.key === sky.key) ?? null;
  return {
    analysis: analyse(sky.geometry, sky, target),
    sky,
    target,
    tracks: null,
    synthetic: sky.synthetic,
    skipped: skyHours.length - sky.hours + targetHours.length - (target?.hours ?? 0),
  };
}

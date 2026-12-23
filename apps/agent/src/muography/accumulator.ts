/**
 * Muograph hits → per-minute tracks → hourly documents (spec 0096 FR15; ADR-006).
 *
 * Hits are grouped by their epoch minute (device clock mapped to host time). A minute counts only
 * when it is COMPLETE: never the first or the last minute of a session, and not a minute touched
 * by a silence longer than `maxGapMs` (no hit at all — the muograph's noise and singles keep a
 * steady hit rate, so a silence means the device stopped). Each complete minute is reconstructed
 * with the event builder of `@muonhub/muography` (tracks may straddle a minute edge only within
 * one coincidence window: negligible) and its time-offset accidental count. Minutes are summed into
 * the UTC hour; the hour document is emitted when a later hour starts or the session ends.
 * Live time is nominal (60 s per complete minute): the muograph's dead time is unknown, and
 * a silence shorter than `maxGapMs` counts as live. A telescope near the horizon sees about one event
 * per second, so a shorter limit would throw away good minutes, the emptiest ones first.
 */
import {
  binCount,
  encodeChannelMap,
  buildEvents,
  DEFAULT_OFFSETS_US,
  geometryHash,
  RECONSTRUCTION_VERSION,
  shiftStation,
  sortHits,
  streamCounts,
  tallyEvents,
  type Hit,
  type ReconstructionConfig,
  type TelescopeGeometry,
} from "@muonhub/muography";
import { v2 } from "@muonhub/shared";

const MINUTE = 60_000;
const HOUR = 3_600_000;

export interface AccumulatorOptions {
  readonly geometry: TelescopeGeometry;
  readonly reconstruction: ReconstructionConfig;
  readonly streamId: string;
  readonly deviceType: v2.DeviceType;
  readonly agentVersion: string;
  readonly synthetic: boolean;
  readonly now: () => number;
  readonly maxGapMs?: number;
  readonly offsetsUs?: readonly number[];
}

interface HourAcc {
  hourStart: number;
  sessionId: string;
  minutes: number;
  counts: number[];
  ambiguous: number;
  wideCluster: number;
  incomplete: number;
  stationSingles: number[];
  planeHits: number[];
  offsetTracks: number;
}

export interface MinuteSummary {
  readonly ts: number;
  readonly tracks: number;
  readonly hits: number;
}

export class MuographyAccumulator {
  private sessionId: string | null = null;
  private minuteTs: number | null = null;
  private minuteHits: Hit[] = [];
  /** The current minute started mid-way (first of a session or after a silence). */
  private minutePartial = true;
  private lastEpoch: number | null = null;
  private hour: HourAcc | null = null;
  malformedLines = 0;
  clockAnomalies = 0;
  completeMinutes = 0;
  discardedMinutes = 0;
  lastMinute: MinuteSummary | null = null;
  private readonly maxGap: number;
  private readonly offsets: readonly number[];

  constructor(private readonly o: AccumulatorOptions) {
    this.maxGap = o.maxGapMs ?? 10_000;
    this.offsets = o.offsetsUs ?? DEFAULT_OFFSETS_US;
  }

  /** A new session starts: whatever was open is closed first (its last minute is partial). */
  startSession(sessionId: string): v2.MuographyHour[] {
    const out = this.endSession();
    this.sessionId = sessionId;
    return out;
  }

  /** Add one hit (time-ordered); returns hour documents completed by it. */
  push(hit: Hit, epochMs: number): v2.MuographyHour[] {
    if (this.sessionId === null) return [];
    const out: v2.MuographyHour[] = [];
    const ts = Math.floor(epochMs / MINUTE) * MINUTE;
    const gap = this.lastEpoch !== null && epochMs - this.lastEpoch > this.maxGap;
    this.lastEpoch = epochMs;
    if (this.minuteTs === null) {
      this.minuteTs = ts;
      this.minutePartial = true;
    } else if (gap) {
      this.discard();
      this.minuteTs = ts;
      this.minutePartial = true;
    } else if (ts > this.minuteTs) {
      out.push(...this.closeMinute());
      // Minutes without any hit but no long silence are complete and empty.
      for (let m = this.minuteTs + MINUTE; m < ts; m += MINUTE) {
        this.minuteTs = m;
        this.minutePartial = false;
        out.push(...this.closeMinute());
      }
      this.minuteTs = ts;
      this.minutePartial = false;
    }
    this.minuteHits.push(hit);
    return out;
  }

  /** Session end: the open minute is partial (discarded); the open hour is emitted. */
  endSession(): v2.MuographyHour[] {
    if (this.minuteTs !== null) this.discard();
    this.minuteTs = null;
    this.lastEpoch = null;
    const out = this.flushHour();
    this.sessionId = null;
    return out;
  }

  private discard(): void {
    if (this.minuteTs !== null) this.discardedMinutes++;
    this.minuteHits = [];
  }

  private closeMinute(): v2.MuographyHour[] {
    const ts = this.minuteTs!;
    const hits = this.minuteHits;
    this.minuteHits = [];
    if (this.minutePartial) {
      this.discardedMinutes++;
      return [];
    }
    const out: v2.MuographyHour[] = [];
    const hourStart = Math.floor(ts / HOUR) * HOUR;
    if (this.hour !== null && this.hour.hourStart !== hourStart) out.push(...this.flushHour());
    const g = this.o.geometry;
    if (this.hour === null) {
      this.hour = {
        hourStart,
        sessionId: this.sessionId!,
        minutes: 0,
        counts: new Array<number>(binCount(g)).fill(0),
        ambiguous: 0,
        wideCluster: 0,
        incomplete: 0,
        stationSingles: new Array<number>(g.stationZCm.length).fill(0),
        planeHits: new Array<number>(g.stationZCm.length * 2).fill(0),
        offsetTracks: 0,
      };
    }
    const h = this.hour;
    const sorted = sortHits(hits);
    const t = tallyEvents(g, buildEvents(g, sorted, this.o.reconstruction));
    h.minutes++;
    t.binCounts.forEach((n, i) => (h.counts[i]! += n));
    h.ambiguous += t.ambiguous;
    h.wideCluster += t.wideCluster;
    h.incomplete += t.incomplete;
    t.stationSingles.forEach((n, i) => (h.stationSingles[i]! += n));
    streamCounts(g, sorted).forEach((n, i) => (h.planeHits[i]! += n));
    const front = g.stationZCm.length - 1;
    for (const off of this.offsets) {
      h.offsetTracks += tallyEvents(
        g,
        buildEvents(g, shiftStation(g, sorted, front, off), this.o.reconstruction),
      ).track;
    }
    this.completeMinutes++;
    this.lastMinute = { ts, tracks: t.track, hits: hits.length };
    return out;
  }

  private flushHour(): v2.MuographyHour[] {
    const h = this.hour;
    this.hour = null;
    if (h === null || h.minutes === 0) return [];
    const g = this.o.geometry;
    const r = this.o.reconstruction;
    const malformed = this.malformedLines;
    const anomalies = this.clockAnomalies;
    this.malformedLines = 0;
    this.clockAnomalies = 0;
    return [
      v2.MuographyHourSchema.parse({
        schemaVersion: 2,
        streamId: this.o.streamId,
        sessionId: h.sessionId,
        hourStart: h.hourStart,
        completeMinutes: h.minutes,
        liveSource: "nominal",
        liveMs: h.minutes * MINUTE,
        binning: { kind: "stripOffset", nx: g.nx, ny: g.ny },
        counts: h.counts,
        quality: {
          ambiguous: h.ambiguous,
          wideCluster: h.wideCluster,
          incomplete: h.incomplete,
          stationSingles: h.stationSingles,
          planeHits: h.planeHits,
          offsetTracks: h.offsetTracks,
          offsetCount: this.offsets.length,
          malformedLines: malformed,
          clockAnomalies: anomalies,
        },
        provenance: {
          reconstructionVersion: RECONSTRUCTION_VERSION,
          geometryHash: geometryHash(g),
          geometryLabel: g.label,
          pitchCm: g.pitchCm,
          stripWidthCm: g.stripWidthCm,
          stationZCm: [...g.stationZCm],
          channelMap: encodeChannelMap(g.channelMap),
          pointing: g.pointing,
          windowUs: r.windowUs,
          maxClusterSize: r.maxClusterSize,
          ambiguity: r.ambiguity,
          maxResidualStrips: r.maxResidualStrips,
          agentVersion: this.o.agentVersion,
          deviceTypeId: this.o.deviceType.id,
          deviceTypeVersion: this.o.deviceType.version,
        },
        ...(this.o.synthetic ? { synthetic: true } : {}),
        createdAt: this.o.now(),
      }),
    ];
  }
}

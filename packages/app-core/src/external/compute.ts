/**
 * Pure helpers of the external-data page (spec 0100 FR5): read a downloaded file with the right
 * parser, turn a stream's minutes into a rate on the source's cadence, and pair two series by time.
 */
import {
  ExternalDataError,
  detectForbushDecreases,
  parseDonkiGst,
  parseGfzKp,
  parseKyotoDst,
  parseNmdbAscii,
  parseSwpcKp,
  type ExternalEvent,
  type ExternalPoint,
  type ExternalSeries,
} from "@muonhub/external-data";
import { binSeries, correlationTest, crossCorrelation, type MinuteCounts } from "@muonhub/physics";

export interface Loaded {
  readonly series: readonly ExternalSeries[];
  readonly events: readonly ExternalEvent[];
}

/** Recognises what a downloaded file is by its shape and reads it with that source's parser. */
export function readExternalFile(text: string): Loaded {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let data: unknown;
    try {
      data = JSON.parse(trimmed) as unknown;
    } catch {
      throw new ExternalDataError("unexpected-shape", "not JSON");
    }
    if (
      Array.isArray(data) &&
      data.some((r) => typeof r === "object" && r !== null && "gstID" in r)
    ) {
      return { series: [], events: parseDonkiGst(data) };
    }
    if (Array.isArray(data)) return { series: [parseSwpcKp(data)], events: [] };
    return { series: [parseGfzKp(data)], events: [] };
  }
  // NMDB and Kyoto print their tables in web pages; a saved page reads like its text.
  const plain = text.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d;/m.test(plain)) {
    return { series: parseNmdbAscii(plain), events: [] };
  }
  return { series: [parseKyotoDst(plain)], events: [] };
}

/**
 * The stream's rate (counts per live second, with its counting σ) on bins of `binMs`, only where at least half the bin
 * has minutes. Not corrected for pressure: a pressure change moves the muon rate too.
 */
export function muonRate(
  minutes: readonly MinuteCounts[],
  fromTs: number,
  toTs: number,
  binMs: number,
): ExternalPoint[] {
  if (minutes.length === 0 || toTs <= fromTs) return [];
  const start = Math.floor(fromTs / binMs) * binMs;
  return binSeries(minutes, { fromTs: start, toTs, binMs, minCoverage: 0.5 }).flatMap((b) =>
    b === undefined || b.liveS <= 0
      ? []
      : [
          {
            t: b.start,
            v: b.counts / b.liveS,
            sigma: Math.sqrt(Math.max(b.counts, 1)) / b.liveS,
          },
        ],
  );
}

export interface Paired {
  readonly starts: number[];
  readonly x: number[];
  readonly y: number[];
}

/** Values of `a` and `b` at the times both have. */
export function pairByTime(a: readonly ExternalPoint[], b: readonly ExternalPoint[]): Paired {
  const at = new Map(b.map((p) => [p.t, p.v] as const));
  const out: Paired = { starts: [], x: [], y: [] };
  for (const p of a) {
    const v = at.get(p.t);
    if (v === undefined) continue;
    out.starts.push(p.t);
    out.x.push(p.v);
    out.y.push(v);
  }
  return out;
}

/** Points inside [fromTs, toTs). */
export const within = (
  p: readonly ExternalPoint[],
  fromTs: number,
  toTs: number,
): ExternalPoint[] => p.filter((x) => x.t >= fromTs && x.t < toTs);

/** A stream beside an external series: both on its cadence, their drops, and how they go together. */
export function compareExternal(o: {
  readonly minutes: readonly MinuteCounts[] | null;
  readonly selected: ExternalSeries | undefined;
  readonly fromTs: number;
  readonly toTs: number;
  readonly binMs: number;
}) {
  const { minutes, selected, fromTs, toTs, binMs } = o;
  const rate = minutes === null ? [] : muonRate(minutes, fromTs, toTs, binMs);
  const ext = selected === undefined ? [] : within(selected.points, fromTs, toTs);
  const paired = pairByTime(rate, ext);
  const enough = paired.x.length >= 5;
  return {
    rate,
    ext,
    paired,
    /** Some minute has no measured live time. */
    nominal: minutes?.some((m) => m.liveMs === undefined) === true,
    muonFd: detectForbushDecreases(rate, { thresholdPct: 1 }),
    extFd: selected?.source === "nmdb" ? detectForbushDecreases(ext) : [],
    corr: enough ? correlationTest(paired.x, paired.y) : null,
    lags: enough ? crossCorrelation(paired.starts, paired.x, paired.y, binMs, 8) : null,
  };
}

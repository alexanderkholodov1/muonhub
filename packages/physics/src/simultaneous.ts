/**
 * Hour-scale deviations shared by several stations (spec 0102, proof of concept; backlog B-P-05).
 *
 * Each detector's hours become z against its own median and robust spread (so its own scale and
 * overdispersion count); the detectors of one station become one series, because what they share may be
 * local. In every hour with at least `minStations`, Z = Σz/√k. A candidate is a run of `persistence`
 * consecutive hours with |Z| ≥ threshold and one sign, in which at least `minStations` stations deviate
 * by themselves (|z| ≥ 1) in that direction. A large change in one station can still become a candidate
 * when another drifts the same way by chance or by the daily cycle they share; the p-value judges that.
 *
 * What is expected by chance is measured, not assumed: the stations are shifted against each other by
 * whole days, which keeps each one's autocorrelation and daily cycle and breaks only what happens at
 * the same time. Copies that lose more than a tenth of the common hours (gaps moved apart) are not
 * comparable and are left out. Weather shared by neighbouring stations is NOT removed by this: a simultaneous
 * change of nearby stations is an atmospheric effect until the pressure says otherwise.
 */
import type { HourlyRate } from "./anomalies.js";
import { madSigma, median } from "./math.js";
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface SimultaneousOptions {
  readonly threshold?: number;
  readonly persistence?: number;
  readonly minStations?: number;
  /** Shifted copies to compare with, at most. */
  readonly maxShifts?: number;
}

export interface SimultaneousRun {
  readonly start: number;
  readonly end: number;
  readonly sign: 1 | -1;
  /** The weakest |Z| of the best `persistence` consecutive hours of the run. */
  readonly strength: number;
  /** Share of shifted copies with a run at least this strong anywhere. Absent when not computable. */
  readonly pValue?: number;
}

export interface SimultaneousResult {
  readonly status: ResultStatus;
  readonly runs: readonly SimultaneousRun[];
  readonly combined: readonly { readonly hourStart: number; readonly z: number }[];
  readonly shifts: number;
  readonly provenance: Provenance;
}

type Zs = ReadonlyMap<number, number>;

function zOf(rates: readonly HourlyRate[]): Zs {
  if (rates.length < 24) return new Map();
  const centre = median(rates.map((r) => r.rate));
  const spread = madSigma(rates.map((r) => r.rate));
  const out = new Map<number, number>();
  for (const r of rates) {
    // Never below what counting statistics alone would give.
    const s = Math.max(spread, r.sigma);
    if (s > 0) out.set(r.hourStart, (r.rate - centre) / s);
  }
  return out;
}

/** The detectors of a station as one series. */
function stationZ(detectors: readonly (readonly HourlyRate[])[]): Zs {
  const zs = detectors.map(zOf).filter((m) => m.size > 0);
  if (zs.length <= 1) return zs[0] ?? new Map<number, number>();
  const sum = new Map<number, { z: number; k: number }>();
  for (const m of zs)
    for (const [hour, z] of m) {
      const s = sum.get(hour) ?? { z: 0, k: 0 };
      sum.set(hour, { z: s.z + z, k: s.k + 1 });
    }
  // Normalized again: detectors that vary together would otherwise count as independent.
  return zOf(
    [...sum].map(([hourStart, s]) => ({ hourStart, rate: s.z / Math.sqrt(s.k), sigma: 1 })),
  );
}

interface Combined {
  readonly hourStart: number;
  readonly z: number;
  /** Stations that deviate by themselves, up and down. */
  readonly up: number;
  readonly down: number;
}

function combine(
  stations: readonly Zs[],
  shiftDays: number,
  from: number,
  span: number,
  minStations: number,
): Combined[] {
  const sum = new Map<number, { z: number; k: number; up: number; down: number }>();
  stations.forEach((zs, i) => {
    for (const [hour, z] of zs) {
      const at = from + ((hour - from + i * shiftDays * DAY) % span);
      const s = sum.get(at) ?? { z: 0, k: 0, up: 0, down: 0 };
      sum.set(at, {
        z: s.z + z,
        k: s.k + 1,
        up: s.up + Number(z >= 1),
        down: s.down + Number(z <= -1),
      });
    }
  });
  return [...sum]
    .filter(([, s]) => s.k >= minStations)
    .map(([hourStart, s]) => ({ hourStart, z: s.z / Math.sqrt(s.k), up: s.up, down: s.down }))
    .sort((a, b) => a.hourStart - b.hourStart);
}

/** For every hour that closes `persistence` consecutive hours of one sign, their weakest |Z|. */
function strengths(
  z: readonly Combined[],
  persistence: number,
  minStations: number,
): { end: number; sign: 1 | -1; strength: number }[] {
  const out: { end: number; sign: 1 | -1; strength: number }[] = [];
  for (let i = persistence - 1; i < z.length; i++) {
    const w = z.slice(i - persistence + 1, i + 1);
    const last = w[w.length - 1]!;
    if (last.hourStart - w[0]!.hourStart !== (persistence - 1) * HOUR) continue;
    const sign = last.z >= 0 ? 1 : -1;
    if (w.every((h) => h.z * sign > 0 && (sign > 0 ? h.up : h.down) >= minStations))
      out.push({ end: last.hourStart, sign, strength: Math.min(...w.map((h) => Math.abs(h.z))) });
  }
  return out;
}

export function simultaneousDeviations(
  /** Station → its detectors → their hours. */
  stations: readonly (readonly (readonly HourlyRate[])[])[],
  options: SimultaneousOptions = {},
): SimultaneousResult {
  const threshold = options.threshold ?? 3;
  const persistence = options.persistence ?? 3;
  const minStations = Math.max(2, options.minStations ?? 2);
  const maxShifts = options.maxShifts ?? 500;
  const prov = provenance("simultaneousDeviations", {
    threshold,
    persistence,
    minStations,
    maxShifts,
  });
  const zs = stations.map(stationZ).filter((m) => m.size > 0);
  const none = { runs: [], combined: [], shifts: 0, provenance: prov } as const;
  if (zs.length < minStations) return { status: "not-computable", ...none };
  const hours = zs.flatMap((m) => [...m.keys()]);
  const from = Math.floor(hours.reduce((a, b) => Math.min(a, b)) / DAY) * DAY;
  const days = Math.floor((hours.reduce((a, b) => Math.max(a, b)) - from) / DAY) + 1;
  const combined = combine(zs, 0, from, days * DAY, minStations);
  const enough = combined.some(
    (h, i) =>
      (combined[i + persistence - 1]?.hourStart ?? 0) - h.hourStart === (persistence - 1) * HOUR,
  );
  if (!enough) return { status: "not-computable", ...none };
  const best: number[] = [];
  for (let s = 1; s < days && best.length < maxShifts; s++) {
    // A shift that brings two stations back together would keep what it must break.
    let apart = true;
    for (let d = 1; d < zs.length; d++) if ((d * s) % days === 0) apart = false;
    if (!apart) continue;
    const copy = combine(zs, s, from, days * DAY, minStations);
    if (copy.length < 0.9 * combined.length) continue;
    const found = strengths(copy, persistence, minStations);
    best.push(found.reduce((m, f) => Math.max(m, f.strength), 0));
  }
  const runs: { start: number; end: number; sign: 1 | -1; strength: number }[] = [];
  for (const f of strengths(combined, persistence, minStations)) {
    if (f.strength < threshold) continue;
    const start = f.end - (persistence - 1) * HOUR;
    const prev = runs[runs.length - 1];
    if (prev !== undefined && prev.sign === f.sign && start <= prev.end) {
      prev.end = f.end + HOUR;
      prev.strength = Math.max(prev.strength, f.strength);
    } else runs.push({ start, end: f.end + HOUR, sign: f.sign, strength: f.strength });
  }
  return {
    status: "ok",
    runs: runs.map((r) => ({
      ...r,
      // Fewer than 20 copies cannot say anything below 5 %.
      ...(best.length < 20
        ? {}
        : { pValue: (1 + best.filter((b) => b >= r.strength).length) / (1 + best.length) }),
    })),
    combined: combined.map(({ hourStart, z }) => ({ hourStart, z })),
    shifts: best.length,
    provenance: prov,
  };
}

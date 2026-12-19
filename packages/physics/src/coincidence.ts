/**
 * Software coincidences on event timestamps (spec 0095 FR4; THEORETICAL-FOUNDATION §7; B-M3-04).
 *
 * Definitions:
 * - τc is the coincidence HALF-window: events within ±τc of the reference event count (it is not
 *   the dead time);
 * - the first required channel of a hit pattern is the reference; a reference event is a
 *   coincidence when every other required channel, at least `anyOf.min` of `anyOf.channels`, and
 *   none of `veto` has an event within ±τc. Each reference event counts at most once (reference
 *   based counting, with a sorted two-pointer pass, O(N));
 * - expected accidentals for a 2-fold pattern: N_acc = 2·τc·N₁·N₂ / T (equivalently 2·τc·R₁·R₂
 *   as a rate), valid when 2·τc·R ≪ 1; the net uses its exact Poisson form N₁·(1 − e^(−2·τc·R₂)); for any pattern, the empirical offset method shifts the
 *   non-reference channels cyclically by offsets ≫ τc and counts again;
 * - net = (N_obs − N_acc)/(1 − N_acc/N_ref), σ = √(N_obs + σ_acc²)/(1 − N_acc/N_ref): a reference
 *   event with a true partner cannot also be an accidental (for 2·τc·R ≪ 1, net = N_obs − N_acc).
 *
 * Software coincidences between devices on ONE host are limited by the USB-serial latency
 * (can exceed 10 ms), so the window is chosen from the delay histogram; devices on different
 * machines need GPS-grade time (B-M3-04c). "Muon" language is valid for coincidence data (§5, §7).
 */
import { provenance, type Provenance, type ResultStatus } from "./provenance.js";

export interface EventChannel {
  readonly id: string;
  /** Event times in ms, ascending. */
  readonly times: readonly number[];
  /** Subtracted from every time of the channel (latency correction, e.g. from the delay histogram). */
  readonly offsetMs?: number;
}

export interface HitPattern {
  /** Channels that must all fire; the first is the reference. At least one. */
  readonly require: readonly string[];
  readonly anyOf?: { readonly channels: readonly string[]; readonly min: number };
  readonly veto?: readonly string[];
}

export interface ObservationWindow {
  readonly start: number;
  readonly end: number;
}

interface Prepared {
  readonly ref: readonly number[];
  readonly required: (readonly number[])[];
  readonly anyOf: (readonly number[])[];
  readonly veto: (readonly number[])[];
  readonly anyMin: number;
  readonly window: ObservationWindow;
  readonly singles: Readonly<Record<string, number>>;
}

function isAscending(times: readonly number[]): boolean {
  for (let i = 1; i < times.length; i++)
    if ((times[i] as number) < (times[i - 1] as number)) return false;
  return true;
}

/** Channels used by a pattern; at least two, no repeats. */
export function patternChannels(p: HitPattern): string[] {
  const all = [...p.require, ...(p.anyOf?.channels ?? []), ...(p.veto ?? [])];
  return all;
}

function validatePattern(p: HitPattern, ids: ReadonlySet<string>): void {
  if (p.require.length < 1) throw new RangeError("a hit pattern needs a reference channel");
  const all = patternChannels(p);
  if (new Set(all).size !== all.length)
    throw new RangeError("a channel appears twice in the pattern");
  const firing =
    p.require.length + (p.anyOf === undefined ? 0 : Math.min(p.anyOf.min, p.anyOf.channels.length));
  if (firing < 2) throw new RangeError("a coincidence needs at least two firing channels");
  if (p.anyOf !== undefined && (p.anyOf.min < 1 || p.anyOf.min > p.anyOf.channels.length)) {
    throw new RangeError("anyOf.min must be between 1 and the number of anyOf channels");
  }
  for (const id of all) if (!ids.has(id)) throw new RangeError(`unknown channel ${id}`);
}

/** The overlap of the firing channels' spans (first to last event); veto channels do not limit it. */
function overlapOf(chans: readonly EventChannel[]): ObservationWindow {
  let start = -Infinity;
  let end = Infinity;
  for (const c of chans) {
    if (c.times.length === 0) return { start: 0, end: 0 };
    const off = c.offsetMs ?? 0;
    start = Math.max(start, (c.times[0] as number) - off);
    end = Math.min(end, (c.times[c.times.length - 1] as number) - off);
  }
  return { start, end };
}

function prepare(
  channels: readonly EventChannel[],
  pattern: HitPattern,
  window?: ObservationWindow,
): Prepared {
  const byId = new Map(channels.map((c) => [c.id, c]));
  validatePattern(pattern, new Set(byId.keys()));
  const used = patternChannels(pattern).map((id) => byId.get(id) as EventChannel);
  for (const c of used)
    if (!isAscending(c.times)) throw new RangeError(`times of ${c.id} are not ascending`);
  const firing = [...pattern.require, ...(pattern.anyOf?.channels ?? [])];
  const w = window ?? overlapOf(firing.map((id) => byId.get(id) as EventChannel));
  const shifted = (id: string): number[] => {
    const c = byId.get(id) as EventChannel;
    const off = c.offsetMs ?? 0;
    return c.times.map((t) => t - off);
  };
  const inWindow = (ts: readonly number[]): number[] =>
    ts.filter((t) => t >= w.start && t <= w.end);
  const singles: Record<string, number> = {};
  for (const c of used) singles[c.id] = inWindow(shifted(c.id)).length;
  const [refId, ...others] = pattern.require;
  return {
    ref: inWindow(shifted(refId as string)),
    required: others.map(shifted),
    anyOf: (pattern.anyOf?.channels ?? []).map(shifted),
    veto: (pattern.veto ?? []).map(shifted),
    anyMin: pattern.anyOf?.min ?? 0,
    window: w,
    singles,
  };
}

/** Moves a pointer so that times[ptr] ≥ t − τ; reports whether times[ptr] ≤ t + τ. */
function hit(times: readonly number[], ptr: number[], k: number, t: number, tau: number): boolean {
  let p = ptr[k] as number;
  while (p < times.length && (times[p] as number) < t - tau) p++;
  ptr[k] = p;
  return p < times.length && (times[p] as number) <= t + tau;
}

function countPrepared(p: Prepared, tau: number): number {
  const reqPtr = p.required.map(() => 0);
  const anyPtr = p.anyOf.map(() => 0);
  const vetoPtr = p.veto.map(() => 0);
  let count = 0;
  for (const t of p.ref) {
    let ok = true;
    for (let k = 0; k < p.required.length; k++) {
      if (!hit(p.required[k] as number[], reqPtr, k, t, tau)) ok = false;
    }
    let any = 0;
    for (let k = 0; k < p.anyOf.length; k++)
      if (hit(p.anyOf[k] as number[], anyPtr, k, t, tau)) any++;
    let vetoed = false;
    for (let k = 0; k < p.veto.length; k++)
      if (hit(p.veto[k] as number[], vetoPtr, k, t, tau)) vetoed = true;
    if (ok && any >= p.anyMin && !vetoed) count++;
  }
  return count;
}

function cyclicShift(times: readonly number[], w: ObservationWindow, shift: number): number[] {
  const span = w.end - w.start;
  const out: number[] = [];
  for (const t of times) {
    if (t < w.start || t > w.end) continue;
    out.push(w.start + ((((t - w.start + shift) % span) + span) % span));
  }
  return out.sort((a, b) => a - b);
}

export interface CoincidenceOptions {
  /** Observation window; default: overlap of the channels' first and last events. */
  readonly window?: ObservationWindow;
  /** Number of cyclic offsets of the empirical accidental estimate. Default 10. */
  readonly accidentalShifts?: number;
  /** Step between offsets (ms); must be ≫ τc. Default max(1000·τc, 1000 ms). */
  readonly shiftStepMs?: number;
}

export interface CoincidenceResult {
  readonly status: ResultStatus;
  readonly halfWindowMs: number;
  readonly observed: number;
  readonly observationMs: number;
  /** Events per channel within the observation window. */
  readonly singles: Readonly<Record<string, number>>;
  /** 2·τc·N₁·N₂/T, i.e. 2·τc·R₁·R₂·T (2-fold patterns without anyOf/veto only). */
  readonly accidentalLinear?: number;
  /** N₁·(1 − e^(−2·τc·R₂)): the same estimate without the small-window approximation. */
  readonly accidentalAnalytic?: number;
  readonly accidentalAnalyticSigma?: number;
  /** Empirical offset method (always). */
  readonly accidentalEmpirical: number;
  readonly accidentalEmpiricalSigma: number;
  /**
   * Expected accidentals without true coincidences (analytic when available, else empirical). The
   * net count corrects for reference events that already had a true partner.
   */
  readonly accidental: number;
  readonly accidentalSigma: number;
  readonly net: number;
  readonly netSigma: number;
  /** Net coincidence rate (s⁻¹) and its σ. */
  readonly netRate: number;
  readonly netRateSigma: number;
  readonly provenance: Provenance;
}

function isTwoFold(p: HitPattern): boolean {
  return p.require.length === 2 && p.anyOf === undefined && (p.veto?.length ?? 0) === 0;
}

function analyze(
  prep: Prepared,
  pattern: HitPattern,
  tau: number,
  opts: CoincidenceOptions,
): CoincidenceResult {
  const T = prep.window.end - prep.window.start;
  const prov = provenance("findCoincidences", {
    pattern,
    halfWindowMs: tau,
    window: prep.window,
    accidentalShifts: opts.accidentalShifts ?? 10,
  });
  const observed = T > 0 ? countPrepared(prep, tau) : 0;
  const shifts = opts.accidentalShifts ?? 10;
  const shifted = prep.required.length + prep.anyOf.length + prep.veto.length;
  // Offsets stay below the observation span so no two shifts coincide modulo T.
  const step = opts.shiftStepMs ?? Math.min(Math.max(1000 * tau, 1000), T / (shifts * shifted + 1));
  let empirical = 0;
  if (T > 0) {
    for (let k = 1; k <= shifts; k++) {
      let j = 0;
      const shift = (arr: readonly number[]): number[] =>
        cyclicShift(arr, prep.window, k * step * ++j);
      empirical += countPrepared(
        {
          ...prep,
          required: prep.required.map(shift),
          anyOf: prep.anyOf.map(shift),
          veto: prep.veto.map(shift),
        },
        tau,
      );
    }
    empirical /= shifts;
  }
  const empiricalSigma = Math.sqrt(empirical / shifts);
  let linear: number | undefined;
  let analytic: number | undefined;
  let analyticSigma: number | undefined;
  if (isTwoFold(pattern) && T > 0) {
    const n1 = prep.singles[pattern.require[0] as string] as number;
    const n2 = prep.singles[pattern.require[1] as string] as number;
    linear = (2 * tau * n1 * n2) / T;
    // Exact Poisson form: each reference event has ≥ 1 accidental partner with p = 1 − e^(−2τR₂).
    analytic = n1 * -Math.expm1((-2 * tau * n2) / T);
    analyticSigma = n1 > 0 && n2 > 0 ? analytic * Math.sqrt(1 / n1 + 1 / n2) : 0;
  }
  const accidental = analytic ?? empirical;
  const accidentalSigma = analyticSigma ?? empiricalSigma;
  // A reference event that already has its true partner cannot also count as an accidental, so
  // with p = A / N_ref (the chance of an accidental match) N_obs = N_true + p·(N_ref − N_true)
  // ⇒ N_true = (N_obs − A) / (1 − p). For 2·τc·R ≪ 1 this is N_obs − A.
  const nRef = prep.ref.length;
  const pAcc = nRef > 0 ? Math.min(accidental / nRef, 0.999) : 0;
  const net = (observed - accidental) / (1 - pAcc);
  const netSigma = Math.sqrt(observed + accidentalSigma * accidentalSigma) / (1 - pAcc);
  const seconds = T / 1000;
  const base = {
    halfWindowMs: tau,
    observed,
    observationMs: T,
    singles: prep.singles,
    accidentalEmpirical: empirical,
    accidentalEmpiricalSigma: empiricalSigma,
    accidental,
    accidentalSigma,
    net,
    netSigma,
    netRate: seconds > 0 ? net / seconds : 0,
    netRateSigma: seconds > 0 ? netSigma / seconds : 0,
    provenance: prov,
  };
  const status: ResultStatus = T > 0 ? "ok" : "not-computable";
  return analytic === undefined
    ? { ...base, status }
    : {
        ...base,
        status,
        accidentalLinear: linear as number,
        accidentalAnalytic: analytic,
        accidentalAnalyticSigma: analyticSigma as number,
      };
}

export function findCoincidences(
  channels: readonly EventChannel[],
  pattern: HitPattern,
  halfWindowMs: number,
  opts: CoincidenceOptions = {},
): CoincidenceResult {
  if (!(halfWindowMs > 0) || !Number.isFinite(halfWindowMs)) {
    throw new RangeError(`halfWindowMs must be finite and > 0, got ${halfWindowMs}`);
  }
  return analyze(prepare(channels, pattern, opts.window), pattern, halfWindowMs, opts);
}

export interface WindowScan {
  readonly results: readonly CoincidenceResult[];
  /** Index of the first window of the plateau, when there is one. */
  readonly plateauIndex?: number;
  /** Weighted mean net rate (s⁻¹) over the plateau, and its σ. */
  readonly plateauNetRate?: number;
  readonly plateauNetRateSigma?: number;
  readonly provenance: Provenance;
}

/**
 * Window scan (plateau = true coincidences, slope = accidentals). The plateau starts at the first
 * window from which every later net rate agrees with the weighted mean of that run within
 * `k`·σ (default 2) and the run has at least `minRun` windows (default 3). Nets of nested windows
 * are correlated, so this is a heuristic guide for choosing τc, not a test.
 */
export function scanWindows(
  channels: readonly EventChannel[],
  pattern: HitPattern,
  halfWindowsMs: readonly number[],
  opts: CoincidenceOptions & {
    readonly k?: number;
    readonly minRun?: number;
    readonly resolutionMs?: number;
  } = {},
): WindowScan {
  const k = opts.k ?? 2;
  const minRun = opts.minRun ?? 3;
  const resolution = opts.resolutionMs ?? 0;
  const taus = [...halfWindowsMs].filter((t) => t > 0 && t >= resolution).sort((a, b) => a - b);
  const prep = prepare(channels, pattern, opts.window);
  const results = taus.map((tau) => analyze(prep, pattern, tau, opts));
  const prov = provenance("scanWindows", {
    halfWindowsMs: taus,
    k,
    minRun,
    resolutionMs: resolution,
  });
  for (let i = 0; i + minRun <= results.length; i++) {
    const run = results.slice(i);
    let wsum = 0;
    let vsum = 0;
    for (const r of run) {
      const w = r.netRateSigma > 0 ? 1 / (r.netRateSigma * r.netRateSigma) : 0;
      wsum += w;
      vsum += w * r.netRate;
    }
    if (wsum === 0) continue;
    const m = vsum / wsum;
    if (m <= 0) continue;
    if (run.every((r) => Math.abs(r.netRate - m) <= k * r.netRateSigma)) {
      return {
        results,
        plateauIndex: i,
        plateauNetRate: m,
        plateauNetRateSigma: Math.sqrt(1 / wsum),
        provenance: prov,
      };
    }
  }
  return { results, provenance: prov };
}

export interface DelayHistogram {
  readonly channel: string;
  readonly binMs: number;
  /** Lower edges from −maxLag. */
  readonly edges: readonly number[];
  readonly counts: readonly number[];
  readonly pairs: number;
  /** Median Δt (ms) of the pairs within ±2 bins of the highest bin: the proposed channel offset. */
  readonly peakOffsetMs?: number;
  readonly provenance: Provenance;
}

/**
 * For each reference event, Δt = t_other − t_ref to the NEAREST event of `channel` within ±maxLag.
 * True coincidences form a peak at the latency offset; accidentals a flat floor.
 */
export function delayHistogram(
  reference: EventChannel,
  other: EventChannel,
  maxLagMs: number,
  binMs: number,
): DelayHistogram {
  if (!(binMs > 0) || !(maxLagMs > 0) || maxLagMs < binMs) {
    throw new RangeError("need 0 < binMs ≤ maxLagMs");
  }
  if (!isAscending(reference.times) || !isAscending(other.times)) {
    throw new RangeError("times must be ascending");
  }
  const nBins = Math.ceil((2 * maxLagMs) / binMs);
  const counts = new Array<number>(nBins).fill(0);
  const edges = Array.from({ length: nBins }, (_, i) => -maxLagMs + i * binMs);
  const deltas: number[] = [];
  const ro = reference.offsetMs ?? 0;
  const oo = other.offsetMs ?? 0;
  let p = 0;
  for (const raw of reference.times) {
    const t = raw - ro;
    while (p < other.times.length && (other.times[p] as number) - oo < t - maxLagMs) p++;
    let best: number | undefined;
    for (let q = p; q < other.times.length; q++) {
      const d = (other.times[q] as number) - oo - t;
      if (d > maxLagMs) break;
      if (best === undefined || Math.abs(d) < Math.abs(best)) best = d;
    }
    if (best === undefined) continue;
    deltas.push(best);
    const i = Math.min(nBins - 1, Math.floor((best + maxLagMs) / binMs));
    counts[i] = (counts[i] as number) + 1;
  }
  const prov = provenance("delayHistogram", { maxLagMs, binMs, channel: other.id });
  let peak = -1;
  for (let i = 0; i < nBins; i++)
    if (peak < 0 || (counts[i] as number) > (counts[peak] as number)) peak = i;
  const base = { channel: other.id, binMs, edges, counts, pairs: deltas.length, provenance: prov };
  if (deltas.length === 0) return base;
  const lo = -maxLagMs + (peak - 2) * binMs;
  const hi = -maxLagMs + (peak + 3) * binMs;
  const inPeak = deltas.filter((d) => d >= lo && d < hi).sort((a, b) => a - b);
  const mid = inPeak.length >> 1;
  const median =
    inPeak.length % 2 === 1
      ? (inPeak[mid] as number)
      : ((inPeak[mid - 1] as number) + (inPeak[mid] as number)) / 2;
  return { ...base, peakOffsetMs: median };
}

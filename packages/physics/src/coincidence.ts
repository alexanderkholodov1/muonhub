/**
 * Software coincidences on event timestamps (spec 0095 FR4; THEORETICAL-FOUNDATION §7; B-M3-04).
 *
 * Definitions:
 * - τc is the coincidence HALF-window: events within ±τc of the reference event count (it is not
 *   the dead time);
 * - the first required channel of a hit pattern is the reference; a reference event is a
 *   coincidence when every other required channel, at least `anyOf.min` of `anyOf.channels`, and
 *   none of `veto` has an event within ±τc. Each reference event counts at most once;
 * - only time when every channel was recording counts (`intervals`, or found from the data: a
 *   silence that a Poisson process at the channel's own rate would show less than once in 10⁹ is
 *   an interruption, not a quiet period);
 * - shorter silences shared by the channels cannot be told apart from quiet time one by one; together
 *   they gather pairs also at delays no coincidence has, and `scanWindows` then finds no plateau
 *   (`SharedPauses`). Give `intervals` when they are known;
 * - timestamps on a grid g (whole milliseconds) accept a whole number of steps, so the window that
 *   gathers accidentals is W = g·#{k : |k·g + phase| ≤ τc} (2·τc + g for integer τc), not 2·τc;
 * - 2-fold: N_acc = Σ over the intervals of N₁·(1 − e^(−W·R₂)). When the offset method disagrees by
 *   more than 3σ (rates that drift), the offset method is used and `accidentalMethod` says so;
 * - any pattern: the offset method shifts the REFERENCE cyclically by offsets ≫ τc and leaves the
 *   other channels together, so real pairs among them stay in the background. For each reference
 *   event the observed hits are G ∪ H (genuine partners G, random hits H, independent), hence
 *   P(no hit in U) = P(no G in U)·P(no H in U) for every set U of channels. Dividing the measured
 *   probabilities gives the distribution of G, and the net count is N_ref·P(G fulfils the pattern).
 *   A real pair with a random third is therefore background. For two channels this is
 *   net = (N_obs − N_acc)/(1 − N_acc/N_ref).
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

/** Tolerance of the comparisons with ±τc (ms): far below any clock, above rounding of the sums. */
const EPS = 1e-6;
/** 2^n hit sets are tabulated. */
const MAX_OTHERS = 10;

interface Interval {
  readonly live: number;
  readonly nRef: number;
  /** Events per other channel. */
  readonly n: readonly number[];
}

/** The channels on the live-time axis: the recorded intervals one after another. */
interface Prepared {
  readonly ref: readonly number[];
  readonly others: readonly (readonly number[])[];
  /** Phase of t_other − t_ref on the timestamp grid, per other channel. */
  readonly phases: readonly number[];
  readonly gridMs: number;
  readonly intervals: readonly Interval[];
  readonly liveMs: number;
  /** Length of the axis, with the guards between intervals. */
  readonly span: number;
  /** Whether a set of hits (bit k = other channel k) fulfils the pattern. */
  readonly fulfils: readonly boolean[];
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

/** Greatest common step of all the times (0 when any is fractional): 1 for whole milliseconds. */
function timestampGrid(chans: readonly EventChannel[]): number {
  const t0 = chans.find((c) => c.times.length > 0)?.times[0] ?? 0;
  let g = 0;
  for (const c of chans)
    for (const t of c.times) {
      if (!Number.isInteger(t)) return 0;
      let a = Math.abs(t - t0);
      while (a !== 0) [g, a] = [a, g % a];
      if (g === 1) break;
    }
  if (g !== 1) return g;
  return chans.every((c) => c.times.every(Number.isInteger)) ? 1 : 0;
}

/** Spans in which a channel was recording: cut at silences its own rate cannot explain. */
function recordedSpans(times: readonly number[], w: ObservationWindow): ObservationWindow[] {
  const inside = times.filter((t) => t >= w.start && t <= w.end);
  if (inside.length < 2) return [w];
  const longest = (Math.log(inside.length * 1e9) * (w.end - w.start)) / inside.length;
  const out: ObservationWindow[] = [];
  let start = w.start;
  let prev = w.start;
  for (const t of [...inside, w.end]) {
    if (t - prev > longest) {
      out.push({ start, end: prev });
      start = t;
    }
    prev = t;
  }
  out.push({ start, end: w.end });
  return out;
}

function intersect(
  a: readonly ObservationWindow[],
  b: readonly ObservationWindow[],
): ObservationWindow[] {
  const out: ObservationWindow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a[i] as ObservationWindow;
    const y = b[j] as ObservationWindow;
    const start = Math.max(x.start, y.start);
    const end = Math.min(x.end, y.end);
    if (end > start) out.push({ start, end });
    if (x.end < y.end) i++;
    else j++;
  }
  return out;
}

function prepare(
  channels: readonly EventChannel[],
  pattern: HitPattern,
  tauMax: number,
  opts: CoincidenceOptions,
): Prepared {
  const byId = new Map(channels.map((c) => [c.id, c]));
  validatePattern(pattern, new Set(byId.keys()));
  const used = patternChannels(pattern).map((id) => byId.get(id) as EventChannel);
  if (used.length - 1 > MAX_OTHERS)
    throw new RangeError(`a hit pattern takes at most ${MAX_OTHERS + 1} channels`);
  for (const c of used)
    if (!isAscending(c.times)) throw new RangeError(`times of ${c.id} are not ascending`);
  const firing = [...pattern.require, ...(pattern.anyOf?.channels ?? [])];
  const w = opts.window ?? overlapOf(firing.map((id) => byId.get(id) as EventChannel));

  // Small numbers from here on, so that ±τc is compared without the rounding of epoch times.
  const t0 = w.start;
  const gridMs = opts.timestampGridMs ?? timestampGrid(used);
  const rel = used.map((c) => c.times.map((t) => t - t0 - (c.offsetMs ?? 0)));
  const whole = { start: 0, end: w.end - w.start };
  let live: ObservationWindow[] = whole.end > 0 ? [whole] : [];
  if (opts.intervals !== undefined) {
    const given = opts.intervals
      .map((i) => ({ start: i.start - t0, end: i.end - t0 }))
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < given.length; i++)
      if ((given[i] as ObservationWindow).start < (given[i - 1] as ObservationWindow).end)
        throw new RangeError("intervals must not overlap");
    live = intersect(live, given);
  } else for (const times of rel) live = intersect(live, recordedSpans(times, whole));

  // The intervals one after another, moved by whole grid steps so every phase is kept.
  const guard = 2 * tauMax + gridMs;
  const snap = (x: number): number => (gridMs > 0 ? Math.ceil(x / gridMs) * gridMs : x);
  const axis: number[][] = used.map(() => []);
  const cursor = used.map(() => 0);
  const intervals: Interval[] = [];
  let end = 0;
  let liveMs = 0;
  for (const i of live) {
    const move = snap(end - i.start);
    const n = rel.map((times, c) => {
      let p = cursor[c] as number;
      while (p < times.length && (times[p] as number) < i.start) p++;
      const first = p;
      while (p < times.length && (times[p] as number) <= i.end)
        (axis[c] as number[]).push((times[p++] as number) + move);
      cursor[c] = p;
      return p - first;
    });
    intervals.push({ live: i.end - i.start, nRef: n[0] as number, n: n.slice(1) });
    liveMs += i.end - i.start;
    end = i.end + move + guard;
  }

  const others = used.slice(1);
  const nRequired = pattern.require.length - 1;
  const nAny = pattern.anyOf?.channels.length ?? 0;
  const anyMin = pattern.anyOf?.min ?? 0;
  const fulfils = Array.from({ length: 1 << others.length }, (_, set) => {
    let any = 0;
    for (let k = 0; k < others.length; k++) {
      const on = (set & (1 << k)) !== 0;
      if (k < nRequired ? !on : k >= nRequired + nAny && on) return false;
      if (on && k >= nRequired) any++;
    }
    return any >= anyMin;
  });
  const first = (c: EventChannel): number =>
    c.times.length === 0 ? 0 : (c.times[0] as number) - t0 - (c.offsetMs ?? 0);
  return {
    ref: axis[0] as number[],
    others: axis.slice(1),
    phases: others.map((c) => first(c) - first(used[0] as EventChannel)),
    gridMs,
    intervals,
    liveMs,
    span: snap(end),
    fulfils,
    window: w,
    singles: Object.fromEntries(used.map((c, k) => [c.id, (axis[k] as number[]).length])),
  };
}

/** How many reference events have each set of hits within ±τ. */
function hitSets(
  ref: readonly number[],
  others: readonly (readonly number[])[],
  tau: number,
): number[] {
  const out = new Array<number>(1 << others.length).fill(0);
  const ptr = others.map(() => 0);
  const reach = tau + EPS;
  for (const t of ref) {
    let set = 0;
    for (let k = 0; k < others.length; k++) {
      const times = others[k] as readonly number[];
      let p = ptr[k] as number;
      while (p < times.length && (times[p] as number) < t - reach) p++;
      ptr[k] = p;
      if (p < times.length && (times[p] as number) <= t + reach) set |= 1 << k;
    }
    out[set] = (out[set] as number) + 1;
  }
  return out;
}

/** `ref` moved cyclically on the axis, still ascending. */
function cyclicShift(ref: readonly number[], span: number, shift: number): number[] {
  const wrapped: number[] = [];
  const kept: number[] = [];
  for (const t of ref) {
    const m = t + shift;
    if (m >= span) wrapped.push(m - span);
    else kept.push(m);
  }
  return [...wrapped, ...kept];
}

/** Width of the window that gathers accidentals: whole grid steps, or 2·τ in continuous time. */
function acceptedWidth(tau: number, phase: number, grid: number): number {
  if (!(grid > 0)) return 2 * tau;
  const hi = Math.floor((tau - phase + EPS) / grid);
  const lo = Math.ceil((-tau - phase - EPS) / grid);
  return Math.max(0, hi - lo + 1) * grid;
}

export interface CoincidenceOptions {
  /** Observation window; default: overlap of the channels' first and last events. */
  readonly window?: ObservationWindow;
  /** When every channel was recording. Default: found from the data (see the file header). */
  readonly intervals?: readonly ObservationWindow[];
  /** Step of the timestamps (ms), 0 for continuous time. Default: found from the data. */
  readonly timestampGridMs?: number;
  /** Number of cyclic offsets of the empirical accidental estimate. Default 10. */
  readonly accidentalShifts?: number;
  /** Step between offsets (ms); must be ≫ τc. Default max(1000·τc, 1000 ms). */
  readonly shiftStepMs?: number;
}

export interface CoincidenceResult {
  /** `not-computable`: no common recorded time or no reference event; the numbers are absent. */
  readonly status: ResultStatus;
  readonly halfWindowMs: number;
  readonly observed: number;
  /** Time every channel was recording. */
  readonly observationMs: number;
  /** Events per channel within the observation time. */
  readonly singles: Readonly<Record<string, number>>;
  /** Σ W·N₁·N₂/T, W the accepted width (2-fold patterns without anyOf/veto only). */
  readonly accidentalLinear?: number;
  /** Σ N₁·(1 − e^(−W·R₂)): the same estimate without the small-window approximation. */
  readonly accidentalAnalytic?: number;
  readonly accidentalAnalyticSigma?: number;
  /** From the offset method. */
  readonly accidentalEmpirical?: number;
  readonly accidentalEmpiricalSigma?: number;
  /**
   * Accidentals. 2-fold: those expected without true coincidences (the net corrects for reference
   * events that already had a true partner). Other patterns: those expected in this sample, a real
   * partial coincidence completed by chance included.
   */
  readonly accidental?: number;
  readonly accidentalSigma?: number;
  /** `empirical` for a 2-fold pattern means that the formula did not hold (see the file header). */
  readonly accidentalMethod?: "analytic" | "empirical";
  readonly net?: number;
  readonly netSigma?: number;
  /** Net coincidence rate (s⁻¹) and its σ. */
  readonly netRate?: number;
  readonly netRateSigma?: number;
  readonly provenance: Provenance;
}

function isTwoFold(p: HitPattern): boolean {
  return p.require.length === 2 && p.anyOf === undefined && (p.veto?.length ?? 0) === 0;
}

interface Estimate {
  readonly accidental: number;
  readonly accidentalSigma: number;
  readonly net: number;
  readonly netSigma: number;
}

/** Net count of any pattern from the hit sets seen (`seen`) and seen by chance (`chance`). */
function separate(
  seen: readonly number[],
  chance: readonly number[],
  fulfils: readonly boolean[],
): Estimate | undefined {
  const size = seen.length;
  const total = (h: readonly number[]): number => h.reduce((s, v) => s + v, 0);
  const nRef = total(seen);
  const nChance = total(chance);
  const f = seen.map((v) => v / nRef);
  const h = chance.map((v) => v / nChance);
  const inside = (s: number, v: number): boolean => (s & v) === s;
  const bits = (v: number): number => {
    let n = 0;
    for (let x = v; x !== 0; x &= x - 1) n++;
    return n;
  };
  // F(V), H(V): probability that every hit is within the set V.
  const F = new Array<number>(size).fill(0);
  const H = new Array<number>(size).fill(0);
  // net = N_ref · Σ_V a(V) · F(V)/H(V)
  const a = new Array<number>(size).fill(0);
  for (let v = 0; v < size; v++)
    for (let s = 0; s < size; s++) {
      if (inside(s, v)) {
        F[v] = (F[v] as number) + (f[s] as number);
        H[v] = (H[v] as number) + (h[s] as number);
      }
      if (inside(v, s) && fulfils[s] === true)
        a[v] = (a[v] as number) + ((bits(s) - bits(v)) % 2 === 0 ? 1 : -1);
    }
  let net = 0;
  let variance = 0;
  let background = 0;
  let hMean = 0;
  let hSquare = 0;
  for (let s = 0; s < size; s++) {
    let w = 0;
    let dh = 0;
    for (let v = 0; v < size; v++) {
      if (!inside(s, v) || a[v] === 0) continue;
      if (!((H[v] as number) > 0)) return undefined;
      w += (a[v] as number) / (H[v] as number);
      dh -= ((a[v] as number) * (F[v] as number)) / (H[v] as number) ** 2;
    }
    const n = seen[s] as number;
    net += w * n;
    variance += w * w * n;
    if (fulfils[s] !== true) background += w * w * n;
    hMean += dh * (h[s] as number);
    hSquare += dh * dh * (h[s] as number);
  }
  const fromChance = (nRef * nRef * Math.max(0, hSquare - hMean * hMean)) / nChance;
  // What genuine sets that do not fulfil the pattern become with random hits added.
  let accidental = 0;
  for (let g = 0; g < size; g++) {
    if (fulfils[g] === true) continue;
    let q = 0;
    for (let v = 0; v < size; v++)
      if (inside(v, g) && (H[v] as number) > 0)
        q += (((bits(g) - bits(v)) % 2 === 0 ? 1 : -1) * (F[v] as number)) / (H[v] as number);
    let completed = 0;
    for (let s = 0; s < size; s++) if (fulfils[g | s] === true) completed += h[s] as number;
    accidental += nRef * q * completed;
  }
  return {
    accidental: Math.max(0, accidental),
    accidentalSigma: Math.sqrt(background + fromChance),
    net,
    netSigma: Math.sqrt(Math.max(variance, 1) + fromChance),
  };
}

function analyze(
  prep: Prepared,
  pattern: HitPattern,
  tau: number,
  opts: CoincidenceOptions,
): CoincidenceResult {
  const shifts = opts.accidentalShifts ?? 10;
  const nRef = prep.ref.length;
  const seen = hitSets(prep.ref, prep.others, tau);
  const observed = seen.reduce((s, v, set) => (prep.fulfils[set] === true ? s + v : s), 0);
  const base = {
    halfWindowMs: tau,
    observed,
    observationMs: prep.liveMs,
    singles: prep.singles,
    provenance: provenance("findCoincidences", {
      pattern,
      halfWindowMs: tau,
      window: prep.window,
      intervals: prep.intervals.length,
      timestampGridMs: prep.gridMs,
      accidentalShifts: shifts,
    }),
  };
  if (!(prep.liveMs > 0) || nRef === 0) return { ...base, status: "not-computable" };

  // Offsets stay below the axis so no two coincide, and on the grid so they keep the phases.
  const wanted = opts.shiftStepMs ?? Math.min(Math.max(1000 * tau, 1000), prep.span / (shifts + 1));
  const step =
    prep.gridMs > 0 ? Math.max(1, Math.floor(wanted / prep.gridMs)) * prep.gridMs : wanted;
  const chance = new Array<number>(seen.length).fill(0);
  for (let k = 1; k <= shifts; k++)
    hitSets(cyclicShift(prep.ref, prep.span, (k * step) % prep.span), prep.others, tau).forEach(
      (v, set) => {
        chance[set] = (chance[set] as number) + v;
      },
    );

  const seconds = prep.liveMs / 1000;
  const finish = (e: Estimate): Estimate & { netRate: number; netRateSigma: number } => ({
    ...e,
    netRate: e.net / seconds,
    netRateSigma: e.netSigma / seconds,
  });
  if (!isTwoFold(pattern)) {
    const e = separate(seen, chance, prep.fulfils);
    if (e === undefined) return { ...base, status: "not-computable" };
    return {
      ...base,
      ...finish(e),
      status: "ok",
      accidentalEmpirical: e.accidental,
      accidentalEmpiricalSigma: e.accidentalSigma,
      accidentalMethod: "empirical",
    };
  }

  const empirical = (chance[1] as number) / shifts;
  const empiricalSigma = Math.sqrt(Math.max(chance[1] as number, 1)) / shifts;
  const width = acceptedWidth(tau, prep.phases[0] as number, prep.gridMs);
  let linear = 0;
  let analytic = 0;
  let n2 = 0;
  for (const i of prep.intervals) {
    const n = i.n[0] as number;
    n2 += n;
    linear += (width * i.nRef * n) / i.live;
    // Each reference event has ≥ 1 accidental partner with p = 1 − e^(−W·R₂).
    analytic += i.nRef * -Math.expm1((-width * n) / i.live);
  }
  const analyticSigma = n2 > 0 ? analytic * Math.sqrt(1 / nRef + 1 / n2) : 0;
  const holds = Math.abs(analytic - empirical) <= 3 * Math.hypot(analyticSigma, empiricalSigma);
  const accidental = holds ? analytic : empirical;
  const accidentalSigma = holds ? analyticSigma : empiricalSigma;
  // A reference event that already has its true partner cannot also count as an accidental: with
  // p = A/N_ref, N_obs = N_true + p·(N_ref − N_true) ⇒ N_true = (N_obs − A)/(1 − p).
  const free = 1 - accidental / nRef;
  if (!(free > 0)) return { ...base, status: "not-computable" };
  return {
    ...base,
    ...finish({
      accidental,
      accidentalSigma,
      net: (observed - accidental) / free,
      // Nothing observed has the uncertainty of one count, not none.
      netSigma: Math.sqrt(Math.max(observed, 1) + accidentalSigma * accidentalSigma) / free,
    }),
    status: "ok",
    accidentalLinear: linear,
    accidentalAnalytic: analytic,
    accidentalAnalyticSigma: analyticSigma,
    accidentalEmpirical: empirical,
    accidentalEmpiricalSigma: empiricalSigma,
    accidentalMethod: holds ? "analytic" : "empirical",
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
  return analyze(prepare(channels, pattern, halfWindowMs, opts), pattern, halfWindowMs, opts);
}

/**
 * Two channels whose rates rise and fall together (typically: they stop together for a few seconds).
 * Their accidentals are more than their mean rates say, by about `excess`.
 */
export interface SharedPauses {
  readonly channels: readonly [string, string];
  /** Relative excess of pairs at delays beyond any coincidence, over distant shifts of the data. */
  readonly excess: number;
  /** The same in standard deviations of the distant shifts. */
  readonly significance: number;
}

/** Delays from here on (in the widest half-window tried) are taken as beyond any coincidence. */
const FAR = 10;
/** Width of the band of delays compared (ms): shorter than the pauses worth finding. */
const BAND_MS = 1000;
const DISTANT_SHIFTS = 30;
/** Fewer pairs than this in the band cannot show a relevant excess. */
const MIN_BAND_PAIRS = 100;
/** One in some thousands by chance, with the spread taken from 30 shifts. */
const SHARED_SIGMAS = 4;

/** Pairs with lo ≤ |t_b − t_a| ≤ hi, for ascending times. */
function bandPairs(a: readonly number[], b: readonly number[], lo: number, hi: number): number {
  let total = 0;
  for (const [from, to] of [
    [-hi, -lo],
    [lo, hi],
  ] as const) {
    let p = 0;
    let q = 0;
    for (const t of a) {
      while (p < b.length && (b[p] as number) < t + from) p++;
      while (q < b.length && (b[q] as number) <= t + to) q++;
      total += q - p;
    }
  }
  return total;
}

/** The pair of channels with the most significant shared pauses, when there is one. */
function findSharedPauses(
  prep: Prepared,
  ids: readonly string[],
  tauMax: number,
): SharedPauses | undefined {
  const lo = Math.max(FAR * tauMax, 1);
  const hi = lo + BAND_MS;
  const all = [prep.ref, ...prep.others];
  let worst: SharedPauses | undefined;
  if (prep.span < 10 * DISTANT_SHIFTS * hi) return undefined;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i] as readonly number[];
      const b = all[j] as readonly number[];
      if ((a.length * b.length * 2 * BAND_MS) / prep.span < MIN_BAND_PAIRS) continue;
      const near = bandPairs(a, b, lo, hi);
      const distant: number[] = [];
      for (let k = 1; k <= DISTANT_SHIFTS; k++) {
        const s = (k * prep.span) / (DISTANT_SHIFTS + 1);
        distant.push(bandPairs(a, cyclicShift(b, prep.span, s), lo, hi));
      }
      const mean = distant.reduce((x, y) => x + y, 0) / distant.length;
      const variance = distant.reduce((x, y) => x + (y - mean) ** 2, 0) / (distant.length - 1);
      const spread = Math.sqrt(Math.max(variance, mean) * (1 + 1 / distant.length));
      const significance = (near - mean) / spread;
      if (significance >= SHARED_SIGMAS && significance > (worst?.significance ?? 0))
        worst = {
          channels: [ids[i] as string, ids[j] as string],
          excess: near / mean - 1,
          significance,
        };
    }
  return worst;
}

export interface WindowScan {
  readonly results: readonly CoincidenceResult[];
  /** Present when the accidentals are underestimated: no plateau is given then. */
  readonly sharedPauses?: SharedPauses;
  /** Index of the first window of the plateau, when there is one. */
  readonly plateauIndex?: number;
  /** Weighted mean net rate (s⁻¹) over the plateau, and its σ. */
  readonly plateauNetRate?: number;
  readonly plateauNetRateSigma?: number;
  readonly provenance: Provenance;
}

/**
 * Window scan. The plateau starts at the first window from which every later net rate agrees with
 * the weighted mean of that run within `k`·σ (default 2), the run has at least `minRun` windows
 * (default 3) and its first net is at least 3σ above zero: without that, a flat run around zero
 * would pass for a signal. Nets of nested windows are correlated, so the σ of the plateau is that of
 * its first window, never reduced by averaging; this guides the choice of τc and is not a test.
 */
export function scanWindows(
  channels: readonly EventChannel[],
  pattern: HitPattern,
  halfWindowsMs: readonly number[],
  opts: CoincidenceOptions & {
    readonly k?: number;
    readonly minRun?: number;
    /** Windows below this are not tried (e.g. the timestamp resolution). */
    readonly resolutionMs?: number;
  } = {},
): WindowScan {
  const k = opts.k ?? 2;
  const minRun = opts.minRun ?? 3;
  const resolution = opts.resolutionMs ?? 0;
  const taus = [...halfWindowsMs].filter((t) => t > 0 && t >= resolution).sort((a, b) => a - b);
  const prep = prepare(channels, pattern, taus[taus.length - 1] ?? 0, opts);
  const results = taus.map((tau) => analyze(prep, pattern, tau, opts));
  const prov = provenance("scanWindows", {
    halfWindowsMs: taus,
    k,
    minRun,
    resolutionMs: resolution,
  });
  const sharedPauses = findSharedPauses(prep, patternChannels(pattern), taus[taus.length - 1] ?? 0);
  if (sharedPauses !== undefined) return { results, sharedPauses, provenance: prov };
  const nets = results.map((r) => ({ rate: r.netRate, sigma: r.netRateSigma }));
  for (let i = 0; i + minRun <= nets.length; i++) {
    const run = nets.slice(i);
    if (!run.every((r): r is { rate: number; sigma: number } => r.rate !== undefined)) continue;
    const first = run[0] as { rate: number; sigma: number };
    if (first.rate < 3 * first.sigma) continue;
    let wsum = 0;
    let vsum = 0;
    for (const r of run) {
      wsum += 1 / (r.sigma * r.sigma);
      vsum += r.rate / (r.sigma * r.sigma);
    }
    const m = vsum / wsum;
    if (run.every((r) => Math.abs(r.rate - m) <= k * r.sigma)) {
      return {
        results,
        plateauIndex: i,
        plateauNetRate: m,
        plateauNetRateSigma: first.sigma,
        provenance: prov,
      };
    }
  }
  return { results, provenance: prov };
}

export interface DelayHistogram {
  readonly channel: string;
  /** Bin width used: the one asked for, widened to whole steps of the timestamps. */
  readonly binMs: number;
  /** Lower edges from −maxLag. */
  readonly edges: readonly number[];
  readonly counts: readonly number[];
  readonly pairs: number;
  /**
   * Excess (σ, Poisson likelihood ratio) of the 5 bins around the highest one over the flat floor
   * of the others.
   */
  readonly peakSignificance?: number;
  /**
   * Median Δt (ms) of the pairs in that peak: the proposed channel offset. Absent below 5σ: the
   * highest bin of a floor is not a latency, and shifting a channel to it would invent a signal.
   */
  readonly peakOffsetMs?: number;
  readonly provenance: Provenance;
}

const PEAK_SIGMA = 5;

/**
 * Δt = t_other − t_ref of every pair within ±maxLag. True coincidences form a peak at the latency
 * offset; unrelated pairs a flat floor.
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
  const grid = timestampGrid([reference, other]);
  // A bin that is not a whole number of steps would hold more steps than its neighbour.
  const bin = grid > 0 ? Math.min(maxLagMs, Math.ceil(binMs / grid) * grid) : binMs;
  const nBins = Math.ceil((2 * maxLagMs) / bin);
  const counts = new Array<number>(nBins).fill(0);
  const edges = Array.from({ length: nBins }, (_, i) => -maxLagMs + i * bin);
  const deltas: number[] = [];
  const shift = (other.offsetMs ?? 0) - (reference.offsetMs ?? 0);
  let p = 0;
  for (const t of reference.times) {
    while (p < other.times.length && (other.times[p] as number) - t - shift < -maxLagMs) p++;
    for (let q = p; q < other.times.length; q++) {
      const d = (other.times[q] as number) - t - shift;
      if (d >= maxLagMs) break;
      deltas.push(d);
      const i = Math.min(nBins - 1, Math.floor((d + maxLagMs) / bin));
      counts[i] = (counts[i] as number) + 1;
    }
  }
  const prov = provenance("delayHistogram", { maxLagMs, binMs: bin, channel: other.id });
  const base = {
    channel: other.id,
    binMs: bin,
    edges,
    counts,
    pairs: deltas.length,
    provenance: prov,
  };
  if (deltas.length === 0 || nBins <= 5) return base;
  let peak = 0;
  for (let i = 1; i < nBins; i++) if ((counts[i] as number) > (counts[peak] as number)) peak = i;
  const from = Math.max(0, peak - 2);
  const to = Math.min(nBins, peak + 3);
  let n = 0;
  for (let i = from; i < to; i++) n += counts[i] as number;
  const expected = (Math.max(deltas.length - n, 1) * (to - from)) / (nBins - (to - from));
  const significance =
    n <= expected ? 0 : Math.sqrt(2 * (n * Math.log(n / expected) - (n - expected)));
  if (significance < PEAK_SIGMA) return { ...base, peakSignificance: significance };
  const lo = -maxLagMs + from * bin;
  const hi = -maxLagMs + to * bin;
  const inPeak = deltas.filter((d) => d >= lo && d < hi).sort((a, b) => a - b);
  const mid = inPeak.length >> 1;
  const median =
    inPeak.length % 2 === 1
      ? (inPeak[mid] as number)
      : ((inPeak[mid - 1] as number) + (inPeak[mid] as number)) / 2;
  return { ...base, peakSignificance: significance, peakOffsetMs: median };
}

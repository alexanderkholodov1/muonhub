/**
 * Virtual seismometer (spec 0097 FR10; SE-08) — synthetic data only, never mixed with real data.
 *
 * Three channels (Z, N, E) of integer counts at a declared rate (default 100 samples/s): white
 * noise, a microseism (≈ 0.2 Hz, the ocean-generated background), planted events (decaying
 * 5 Hz bursts, strongest on Z), gaps (the device keeps counting but nothing is delivered) and an
 * optional tilt step (a DC offset on a horizontal channel). The ground truth is returned with it.
 *
 * Output follows the ASSUMED, UNVERIFIED line format of the built-in `seismometer-generic` device
 * type: `<deviceMs> <z> <n> <e>` with CRLF; the real sensor's format is unknown (plan D9).
 */
import { Rng } from "../rng.js";
import type { LineSource, Pacing, SourceLine } from "../line-source.js";

export const SEISMOMETER_SYNTHETIC_COMMENT =
  "# MuonHub virtual seismometer - synthetic data, not a real device";
export const SEISMOMETER_COLUMNS_COMMENT = "# deviceMs Z N E";

export interface PlantedSeismicEvent {
  /** Host time of the onset (ms). */
  readonly atMs: number;
  /** Peak amplitude on Z (counts); N and E get `horizontalRatio` of it. */
  readonly amplitude: number;
  readonly freqHz?: number;
  readonly decayS?: number;
  readonly horizontalRatio?: number;
}

export interface SeismometerConfig {
  readonly seed: number;
  /** Host time of the first sample (ms). */
  readonly startMs: number;
  readonly durationS: number;
  readonly rateHz?: number;
  /** White-noise σ (counts). */
  readonly noiseCounts?: number;
  readonly microseism?: { readonly amplitude: number; readonly periodS: number };
  /** DC offset per channel (counts). */
  readonly offsets?: readonly [number, number, number];
  readonly events?: readonly PlantedSeismicEvent[];
  /** Host-time intervals [fromMs, toMs) with no delivered samples. */
  readonly gaps?: readonly { readonly fromMs: number; readonly toMs: number }[];
  readonly tiltStep?: { readonly atMs: number; readonly channel: 1 | 2; readonly counts: number };
  /** Device counter at the first sample (ms); wraps at 2^32 like Arduino millis(). */
  readonly deviceStartMs?: number;
  /** Device clock rate error (ppm): the counter runs fast for a positive value. */
  readonly clockDriftPpm?: number;
}

export interface SeismometerFrame {
  readonly hostMs: number;
  /** Raw device counter (wrapped at 2^32). */
  readonly deviceMs: number;
  readonly values: readonly [number, number, number];
}

export interface SeismometerGroundTruth {
  readonly rateHz: number;
  readonly events: readonly PlantedSeismicEvent[];
  readonly gaps: readonly { readonly fromMs: number; readonly toMs: number }[];
  readonly tiltStep: SeismometerConfig["tiltStep"] | null;
  readonly frames: number;
  readonly synthetic: true;
}

const WRAP = 2 ** 32;

/** Frames in time order (a generator: an hour at 100 Hz is 360 000 frames). */
export function* seismometerFrames(c: SeismometerConfig): Generator<SeismometerFrame> {
  const rate = c.rateHz ?? 100;
  if (!(rate > 0) || !(c.durationS > 0)) throw new RangeError("rate and duration must be positive");
  const rng = new Rng(c.seed >>> 0);
  const sigma = c.noiseCounts ?? 2;
  const micro = c.microseism ?? { amplitude: 6, periodS: 5 };
  const offsets = c.offsets ?? [2048, 2048, 2048];
  const microPhase = [0, 1.1, 2.3].map((p) => p + 2 * Math.PI * rng.uniform());
  const n = Math.round(c.durationS * rate);
  const drift = 1 + (c.clockDriftPpm ?? 0) * 1e-6;
  for (let i = 0; i < n; i++) {
    const hostMs = c.startMs + (i * 1000) / rate;
    const noise = [rng.normal(), rng.normal(), rng.normal()];
    if ((c.gaps ?? []).some((g) => hostMs >= g.fromMs && hostMs < g.toMs)) continue;
    const t = i / rate;
    const values = [0, 1, 2].map((ch) => {
      let v = (offsets[ch] as number) + sigma * (noise[ch] as number);
      // Slow amplitude modulation keeps the microseism from being a pure tone.
      const env = 1 + 0.3 * Math.sin((2 * Math.PI * t) / 1800 + ch);
      v +=
        micro.amplitude *
        env *
        Math.sin((2 * Math.PI * t) / micro.periodS + (microPhase[ch] as number));
      for (const e of c.events ?? []) {
        const dt = (hostMs - e.atMs) / 1000;
        if (dt < 0 || dt > 10 * (e.decayS ?? 2)) continue;
        const a = ch === 0 ? e.amplitude : e.amplitude * (e.horizontalRatio ?? 0.6);
        v +=
          a * Math.exp(-dt / (e.decayS ?? 2)) * Math.sin(2 * Math.PI * (e.freqHz ?? 5) * dt + ch);
      }
      if (c.tiltStep !== undefined && ch === c.tiltStep.channel && hostMs >= c.tiltStep.atMs) {
        v += c.tiltStep.counts;
      }
      return Math.round(v);
    }) as [number, number, number];
    const deviceMs = Math.floor((c.deviceStartMs ?? 0) + i * (1000 / rate) * drift) % WRAP;
    yield { hostMs, deviceMs, values };
  }
}

export function seismometerGroundTruth(c: SeismometerConfig): SeismometerGroundTruth {
  let frames = 0;
  const it = seismometerFrames(c);
  while (it.next().done !== true) frames += 1;
  return {
    rateHz: c.rateHz ?? 100,
    events: c.events ?? [],
    gaps: c.gaps ?? [],
    tiltStep: c.tiltStep ?? null,
    frames,
    synthetic: true,
  };
}

/** One line of the assumed format. */
export function renderSeismometerLine(f: SeismometerFrame): string {
  return `${f.deviceMs} ${f.values[0]} ${f.values[1]} ${f.values[2]}`;
}

/** Every line with its host reception time, header first. */
export function* seismometerLines(
  c: SeismometerConfig,
): Generator<{ text: string; hostMs: number }> {
  yield { text: SEISMOMETER_SYNTHETIC_COMMENT, hostMs: c.startMs };
  yield { text: SEISMOMETER_COLUMNS_COMMENT, hostMs: c.startMs };
  for (const f of seismometerFrames(c)) yield { text: renderSeismometerLine(f), hostMs: f.hostMs };
}

export interface VirtualSeismometer extends LineSource {
  readonly synthetic: true;
}

const CRLF = "\r\n";

function bytesOf(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0x7f;
  return out;
}

/** A `LineSource` the agent reads like a serial port. Lines are batched per `chunkMs` of time. */
export function createVirtualSeismometer(o: {
  config: SeismometerConfig;
  pacing?: Pacing;
  chunkMs?: number;
}): VirtualSeismometer {
  let closed = false;
  const chunkMs = o.chunkMs ?? 100;
  const pacing = o.pacing;
  async function* generate(): AsyncGenerator<SourceLine> {
    const wallStart = pacing?.nowMs() ?? 0;
    let buffer = "";
    let chunkStart: number | null = null;
    let last = o.config.startMs;
    const flush = async (at: number): Promise<SourceLine | null> => {
      if (buffer === "") return null;
      if (pacing) {
        const due = wallStart + (at - o.config.startMs) / pacing.speed;
        const wait = due - pacing.nowMs();
        if (wait > 0) await pacing.sleep(wait);
      }
      const line = { bytes: bytesOf(buffer), hostReceivedAtMs: at };
      buffer = "";
      return line;
    };
    for (const l of seismometerLines(o.config)) {
      if (closed) return;
      if (chunkStart !== null && l.hostMs - chunkStart >= chunkMs) {
        const out = await flush(last);
        if (out !== null) yield out;
        chunkStart = null;
      }
      chunkStart ??= l.hostMs;
      buffer += l.text + CRLF;
      last = l.hostMs;
    }
    const out = await flush(last);
    if (out !== null && !closed) yield out;
  }
  return {
    synthetic: true,
    [Symbol.asyncIterator]: () => generate(),
    close: () => {
      closed = true;
      return Promise.resolve();
    },
  };
}

/** Named scenarios: a quiet hour, an hour with planted events, and one with gaps and a tilt step. */
export function seismometerPreset(
  name: "quiet" | "events" | "disruptions",
  startMs = Date.UTC(2026, 0, 1),
  seed = 20261219,
): SeismometerConfig {
  const base = { seed, startMs, durationS: 3600, deviceStartMs: 4_294_000_000 };
  if (name === "quiet") return base;
  const events = [7, 19, 33, 48].map((m, i) => ({
    atMs: startMs + m * 60_000 + 17_000,
    amplitude: 40 + 15 * i,
  }));
  if (name === "events") return { ...base, events };
  return {
    ...base,
    events,
    gaps: [{ fromMs: startMs + 25 * 60_000 + 30_000, toMs: startMs + 27 * 60_000 }],
    tiltStep: { atMs: startMs + 40 * 60_000, channel: 1, counts: 150 },
    clockDriftPpm: 20,
  };
}

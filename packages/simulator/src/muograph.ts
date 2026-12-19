/**
 * Simulator tier 2: the virtual muograph (spec 0096 FR13; backlog B-MU-07).
 *
 * Physics and detector response come from `@muonhub/muography`'s hit-level Monte Carlo (directions
 * from the site flux model, straight propagation through the telescope, strip efficiencies,
 * crosstalk, noise, an optional target with a planted opacity map). This file adds what a device
 * adds: a free-running device clock in microseconds that wraps (assumed 32-bit, like Arduino
 * `micros()`), host reception times with USB latency, and the **assumed line format** of the
 * built-in device type `muograph-assumed` (unverified until a capture of the real muograph):
 *
 *     # deviceTimeUs channel adc          (header, skipped by the parser)
 *     <deviceTimeUs>\t<channel>\t<adc>    (one line per hit)
 *
 * Synthetic data only; the ground truth is returned apart from the lines.
 */
import {
  IntegralFluxTable,
  plannedMuograph,
  simulateTelescope,
  USFQ_SITE,
  type Hit,
  type McTruth,
  type OpacityField,
  type Site,
  type TelescopeGeometry,
} from "@muonhub/muography";
import { encodeLines } from "./disruptions.js";
import { SYNTHETIC_COMMENT, type LineSource, type Pacing, type SourceLine } from "./line-source.js";
import { Rng } from "./rng.js";

export const MUOGRAPH_HEADER = "# deviceTimeUs channel adc";

export interface MuographSimulationConfig {
  readonly seed: number;
  /** Epoch ms of the true start. */
  readonly startMs: number;
  readonly durationS: number;
  readonly geometry?: TelescopeGeometry;
  readonly site?: Site;
  readonly target?: OpacityField;
  readonly efficiencies?: readonly number[];
  readonly crosstalk?: number;
  readonly noiseRateHz?: number;
  readonly jitterUs?: number;
  /** Device clock value (µs) at the start; default: drawn from the seed. */
  readonly clockStartUs?: number;
  /** Device clock width in bits (default 32: wraps every 71.6 min). */
  readonly clockBits?: number;
  /** Mean host reception latency (ms) and its spread (uniform ± ms). */
  readonly hostLatencyMs?: number;
  readonly hostJitterMs?: number;
  readonly keepTruthTracks?: boolean;
}

export interface MuographHitLine {
  readonly text: string;
  readonly hostMs: number;
  /** True time since the start (µs) — truth, never rendered. */
  readonly trueUs: number;
}

export interface MuographSimulation {
  readonly geometry: TelescopeGeometry;
  readonly hits: readonly Hit[];
  readonly truth: McTruth;
  readonly lines: readonly MuographHitLine[];
  readonly clockStartUs: number;
  readonly clockBits: number;
  readonly synthetic: true;
}

const tables = new Map<number, IntegralFluxTable>();
function tableFor(site: Site): IntegralFluxTable {
  let t = tables.get(site.altitudeM);
  if (t === undefined) tables.set(site.altitudeM, (t = new IntegralFluxTable(site)));
  return t;
}

/** Simulate a virtual muograph run and render its lines. */
export function simulateMuograph(cfg: MuographSimulationConfig): MuographSimulation {
  const rng = new Rng(cfg.seed >>> 0);
  const geometry = cfg.geometry ?? plannedMuograph();
  const bits = cfg.clockBits ?? 32;
  const wrap = 2 ** bits;
  const clockStartUs = cfg.clockStartUs ?? Math.floor(rng.fork("clock").uniform() * wrap);
  const mc = simulateTelescope(
    {
      geometry,
      table: tableFor(cfg.site ?? USFQ_SITE),
      durationS: cfg.durationS,
      ...(cfg.target !== undefined ? { target: cfg.target } : {}),
      ...(cfg.efficiencies !== undefined ? { efficiencies: cfg.efficiencies } : {}),
      ...(cfg.crosstalk !== undefined ? { crosstalk: cfg.crosstalk } : {}),
      ...(cfg.noiseRateHz !== undefined ? { noiseRateHz: cfg.noiseRateHz } : {}),
      ...(cfg.jitterUs !== undefined ? { jitterUs: cfg.jitterUs } : {}),
      ...(cfg.keepTruthTracks !== undefined ? { keepTruthTracks: cfg.keepTruthTracks } : {}),
      resolutionUs: 1,
    },
    rng.fork("telescope"),
  );
  const host = rng.fork("host");
  const latency = cfg.hostLatencyMs ?? 2;
  const spread = cfg.hostJitterMs ?? 1;
  let lastHost = -Infinity;
  const lines: MuographHitLine[] = mc.hits.map((h) => {
    const tick = (((clockStartUs + Math.round(h.tUs)) % wrap) + wrap) % wrap;
    const hostMs = Math.max(
      lastHost,
      cfg.startMs + h.tUs / 1000 + latency + (host.uniform() * 2 - 1) * spread,
    );
    lastHost = hostMs;
    return { text: `${tick}\t${h.channel}\t${Math.round(h.amplitude)}`, hostMs, trueUs: h.tUs };
  });
  return {
    geometry,
    hits: mc.hits,
    truth: mc.truth,
    lines,
    clockStartUs,
    clockBits: bits,
    synthetic: true,
  };
}

/** Serial bytes of a muograph simulation (synthetic comment, header, one line per hit, LF). */
export function renderMuographLines(sim: MuographSimulation, startMs: number): SourceLine[] {
  const rendered = [
    { text: SYNTHETIC_COMMENT, hostMs: startMs, data: false },
    { text: MUOGRAPH_HEADER, hostMs: startMs, data: false },
    ...sim.lines.map((l) => ({ text: l.text, hostMs: l.hostMs, data: true })),
  ];
  return encodeLines(rendered, "LF", new Map()).map((l) => ({
    bytes: l.bytes,
    hostReceivedAtMs: l.hostMs,
  }));
}

/** A virtual muograph as a `LineSource` the agent reads like a serial port. */
export function createVirtualMuograph(
  config: MuographSimulationConfig,
  pacing?: Pacing,
): LineSource & { readonly synthetic: true } {
  let closed = false;
  async function* generate(): AsyncGenerator<SourceLine> {
    const lines = renderMuographLines(simulateMuograph(config), config.startMs);
    const simStart = lines[0]?.hostReceivedAtMs ?? 0;
    const wallStart = pacing?.nowMs() ?? 0;
    for (const line of lines) {
      if (closed) return;
      if (pacing === undefined) {
        yield line;
        continue;
      }
      const due = wallStart + (line.hostReceivedAtMs - simStart) / pacing.speed;
      const wait = due - pacing.nowMs();
      if (wait > 0) await pacing.sleep(wait);
      if (closed) return;
      yield { bytes: line.bytes, hostReceivedAtMs: due };
    }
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

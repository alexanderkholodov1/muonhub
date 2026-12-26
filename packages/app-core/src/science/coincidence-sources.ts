/**
 * Event sources for the coincidence page (spec 0095 FR16): local event files (read in the browser,
 * never uploaded) and a synthetic stacked pair from the simulator (demo, labelled synthetic).
 */
import { hostTimeFor, preset, simulate } from "@muonhub/simulator";
import type { EventChannel } from "@muonhub/physics";

/**
 * Whose clock timed the events: the recording computer in UTC, the same in its local time, or a clock
 * that starts at zero (the detector's own). Times of different clocks cannot be compared.
 */
export type EventClock = "utc" | "local" | "own";

export interface EventFile {
  /** Event times in ms, ascending. */
  times: number[];
  /** Lines without a time (headers, comments, damaged lines). */
  skipped: number;
  clock: EventClock;
  /** The file does not say which column is the time, and its first one numbers the events. */
  counterOnly: boolean;
}

/** A line as the agent stores it: `<ISO-8601 UTC>\t<detector line>`. */
const AGENT_LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)\t/;
/** A line of the v5 bridge: the computer's local time, then the detector line. */
const BRIDGE_LINE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}\.\d{3})\t/;
/** Times since 1970 in ms are above this (1973); a detector's own clock does not reach it. */
const EPOCH_MS = 1e11;

const fieldsOf = (line: string): string[] => {
  const separator = /[,;]/.test(line) ? /[,;]/ : line.includes("\t") ? /\t+/ : /\s+/;
  return line.split(separator).map((f) => f.trim());
};

/** The time column a header names, and what its unit is worth in ms. */
function timeColumn(header: readonly string[]): { index: number; toMs: number } | undefined {
  const named = header
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => /time|^t\b/i.test(name) && !/dead/i.test(name));
  const unitOf = (name: string): string | undefined =>
    /[[(]\s*(ms|us|µs|s)\s*[\])]|_(ms|us|s)$/i
      .exec(name)
      ?.slice(1)
      .find((u) => u !== undefined);
  const column = named.find(({ name }) => unitOf(name) !== undefined) ?? named[0];
  if (column === undefined) return undefined;
  const unit = unitOf(column.name)?.toLowerCase() ?? "ms";
  return { index: column.index, toMs: unit === "s" ? 1000 : unit === "ms" ? 1 : 0.001 };
}

/**
 * Event times from a text file, one event per line (spec 0095 FR16). The time is, in this order: the one
 * the agent or the v5 bridge wrote before each line; the column the header names; the second column
 * of a MuNRa line; otherwise the first column, in ms, unless it only numbers the events.
 */
export function parseEventFile(text: string): EventFile {
  const stamped: Record<"utc" | "local", number[]> = { utc: [], local: [] };
  const columns: number[] = [];
  let column: { index: number; toMs: number } | undefined;
  let assumed = false;
  let lines = 0;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    lines++;
    const agent = AGENT_LINE.exec(raw);
    const bridge = BRIDGE_LINE.exec(raw);
    if (agent !== null || bridge !== null) {
      // The recorder also stamps the header a detector prints when it starts: not an event.
      const rest = raw.slice(raw.indexOf("\t") + 1).trim();
      const at = Date.parse(agent?.[1] ?? `${bridge?.[1] ?? ""}T${bridge?.[2] ?? ""}Z`);
      if (Number.isFinite(at) && /^[-\d{]/.test(rest)) stamped[agent ? "utc" : "local"].push(at);
      continue;
    }
    const fields = fieldsOf(line);
    if (/^[A-Za-z]/.test(line)) {
      column = timeColumn(fields) ?? column;
      continue;
    }
    const munra = column === undefined && fields.at(-1) === "COSMIC";
    const { index, toMs } = column ?? { index: munra ? 1 : 0, toMs: 1 };
    const field = fields[index];
    const value = field === undefined || field === "" ? NaN : Number(field);
    if (!Number.isFinite(value)) continue;
    if (column === undefined && !munra && fields.length > 1) assumed = true;
    columns.push(value * toMs);
  }
  const clock: EventClock =
    stamped.utc.length > 0
      ? "utc"
      : stamped.local.length > 0
        ? "local"
        : (columns[0] ?? 0) > EPOCH_MS
          ? "utc"
          : "own";
  // A file with stamped lines is a recording: a line that lost its stamp has no usable time.
  const times =
    stamped.utc.length > 0 ? stamped.utc : stamped.local.length > 0 ? stamped.local : columns;
  const counterOnly =
    times === columns &&
    assumed &&
    columns.length > 2 &&
    columns.every((v, i) => i === 0 || v - (columns[i - 1] ?? NaN) === 1);
  return {
    times: [...times].sort((a, b) => a - b),
    skipped: lines - times.length,
    clock,
    counterOnly,
  };
}

/**
 * A synthetic stacked pair (simulator preset `stacked-pair`): host reception times of two devices
 * with a relative USB latency, as software on one machine would see them. Synthetic data only.
 */
export function demoChannels(hours = 1, seed = 1): EventChannel[] {
  const base = preset("stacked-pair", { durationMs: hours * 3_600_000, seed });
  const cfg = {
    ...base,
    devices: base.devices.map((d, i) => ({
      ...d,
      hostLatency: { meanMs: i === 0 ? 3 : 11, jitterMs: 1.5 },
    })),
  };
  const sim = simulate(cfg);
  return sim.devices.map((d) => ({
    id: `demo-${d.id}`,
    times: d.recorded
      .filter((e) => e.delivered)
      .map((e) => hostTimeFor(e.trueMs, d.config, d.renderRng))
      .sort((a, b) => a - b),
  }));
}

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

/** Why a file cannot be used: a time is never guessed. */
export type EventFileProblem =
  /** No line has a readable time. */
  | "empty"
  /** Several columns, and nothing says which one is the time. */
  | "column"
  /** The time column has no unit, or one that is not known, or its values do not fit it. */
  | "unit"
  /** The clock goes back (the detector restarted, or the hour changed): the parts cannot be placed in time. */
  | "restart";

export interface EventFile {
  /** Event times in ms, ascending; empty when there is a `problem`. */
  times: number[];
  /** Lines without a time (headers, comments, damaged lines). */
  skipped: number;
  clock: EventClock;
  problem?: EventFileProblem;
}

/** A line as the agent stores it: `<ISO-8601 UTC>\t<detector line>`. */
const AGENT_LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)\t(.*)$/;
/** A line of the v5 bridge: the computer's local time, then the detector line. */
const BRIDGE_LINE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}\.\d{3})\t(.*)$/;
/** Times since 1970 in ms lie between these (1973 and 5138); a detector's own clock stays below. */
const EPOCH_MS = 1e11;
const EPOCH_MS_END = 1e14;
/** A bare number up to here may be a clock of months or seconds since 1970: the file must say which. */
const MAYBE_SECONDS = 1e9;
/** A computer's clock may be corrected back by this much while it records; more is another hour. */
const CORRECTION_MS = 1000;
/** With fewer fields than the firmware sends, a MuNRa line was cut. */
const MUNRA_FIELDS = 10;
/** What a downloaded recording writes between the time and the line: the same time in ms. */
const TIME_AGAIN = /^\d{13}\t/;

const UNITS: readonly [RegExp, number][] = [
  [/^(ms|msec|millis|milliseconds?)$/i, 1],
  [/^(s|secs?|seconds?)$/i, 1000],
  [/^([uµμ]s|[uµμ]sec|micros|microseconds?)$/i, 1e-3],
  [/^(ns|nsec|nanos|nanoseconds?)$/i, 1e-6],
];

/** The fields of a line. With `;` or tabs between them, a comma is a decimal comma. */
function fieldsOf(raw: string): string[] {
  const line = raw.replace(/^\s*#+\s*/, "").replace(/\s+(?=[[(])/g, "");
  const fields = line.includes(";")
    ? line.split(";")
    : line.includes("\t")
      ? line.split(/\t+/)
      : line.includes(",")
        ? line.split(",")
        : line.trim().split(/\s+/);
  const clean = fields.map((f) => f.trim().replace(/^"(.*)"$/, "$1"));
  // A separator at the end of a line starts no column.
  return clean.at(-1) === "" ? clean.slice(0, -1) : clean;
}

interface TimeColumn {
  index: number;
  /** What its unit is worth in ms; undefined when the header does not say. */
  toMs: number | undefined;
  /** How many fields the header has. */
  fields: number;
}

/**
 * The time column of a header; "ambiguous" when it names several; undefined when the line is not a header
 * with a time. A line with a number among its fields is data or a note ("Run time (s), 3600").
 */
function timeColumn(fields: readonly string[]): TimeColumn | "ambiguous" | undefined {
  if (fields.some((f) => Number.isFinite(numberOf(f)))) return undefined;
  // "Accel(XYZ)" stands for three columns.
  const names = fields.flatMap((f) => (/xyz/i.test(f) ? [f, f, f] : [f]));
  const named = names.flatMap((name, index) => {
    if (!/time|^t$|^t[_[(]/i.test(name) || /dead|live/i.test(name)) return [];
    const joined = /(?:time|stamp|^t)(?:[_\s-]+([a-zµμ]+)|([a-zµμ]{2,}))$/i.exec(name);
    const unit = /[[(]([^\])]+)[\])]/.exec(name)?.[1] ?? joined?.[1] ?? joined?.[2];
    const toMs = UNITS.find(([is]) => is.test(unit?.trim() ?? ""))?.[1];
    return [{ index, toMs, fields: names.length }];
  });
  const withUnit = named.filter((c) => c.toMs !== undefined);
  const candidates = withUnit.length > 0 ? withUnit : named;
  return candidates.length > 1 ? "ambiguous" : candidates[0];
}

function numberOf(field: string | undefined): number {
  return field === undefined || field === "" ? NaN : Number(field.replace(",", "."));
}

/**
 * Event times from a text file, one event per line (spec 0095 FR16). The time is, in this order: the one
 * the agent or the v5 bridge wrote before each line; the column the header names, with its unit; the
 * second column of a MuNRa line; the only column, in ms; the first column when it holds times since
 * 1970 in ms. Anything else is refused.
 */
export function parseEventFile(text: string): EventFile {
  const stamped: Record<"utc" | "local", number[]> = { utc: [], local: [] };
  const read: number[] = [];
  let column: TimeColumn | undefined;
  let munra = false;
  /** Text before the first number that names no time: a header of something else, or of an unknown unit. */
  let otherText = false;
  let problem: EventFileProblem | undefined;
  let lines = 0;

  const lineTime = (raw: string): number => {
    const fields = fieldsOf(raw);
    const header = timeColumn(fields);
    if (header === "ambiguous") problem ??= "column";
    else if (header !== undefined) column = header;
    // A line that starts with # is a header or a comment, never an event.
    if (header !== undefined || raw.trimStart().startsWith("#")) return NaN;
    if (column !== undefined) {
      if (column.fields === 1) return numberOf(raw.trim()) * (column.toMs ?? NaN);
      // With other fields than the header's, its columns are not where the header says.
      if (fields.length !== column.fields) return NaN;
      const value = numberOf(fields[column.index]);
      if (Number.isFinite(value) && column.toMs === undefined) problem ??= "unit";
      return value * (column.toMs ?? NaN);
    }
    if (fields.at(-1) === "COSMIC") {
      munra = true;
      return fields.length === MUNRA_FIELDS ? numberOf(fields[1]) : NaN;
    }
    if (munra) return NaN;
    const value = numberOf(fields[0]);
    if (!Number.isFinite(value)) otherText ||= read.length === 0;
    else if (value < EPOCH_MS) {
      if (fields.length > 1) problem ??= "column";
      else if (otherText || value >= MAYBE_SECONDS) problem ??= "unit";
    }
    return value;
  };

  for (const written of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (written.trim() === "") continue;
    const agent = AGENT_LINE.exec(written);
    const bridge = BRIDGE_LINE.exec(written);
    if (agent !== null || bridge !== null) {
      lines++;
      // The recorder also stamps the header a detector prints when it starts: not an event.
      const rest = (agent?.[2] ?? bridge?.[3] ?? "").replace(TIME_AGAIN, "").trim();
      const at = Date.parse(agent?.[1] ?? `${bridge?.[1] ?? ""}T${bridge?.[2] ?? ""}Z`);
      if (Number.isFinite(at) && /^[-\d{]/.test(rest)) stamped[agent ? "utc" : "local"].push(at);
      continue;
    }
    // Two MuNRa events sometimes arrive glued: `…0 COSMIC271 111900 …`.
    for (const raw of written.split(/(?<=COSMIC)(?=\d)/)) {
      lines++;
      const at = lineTime(raw);
      if (Number.isFinite(at)) read.push(at);
    }
  }

  // A file with stamped lines is a recording: a line that lost its stamp has no usable time.
  const recorded: EventClock | undefined =
    stamped.utc.length > 0 ? "utc" : stamped.local.length > 0 ? "local" : undefined;
  const clock = recorded ?? ((read[0] ?? 0) > EPOCH_MS ? "utc" : "own");
  const times = recorded === undefined ? read : stamped[recorded === "utc" ? "utc" : "local"];
  if (recorded !== undefined) problem = undefined;
  if (problem === undefined) {
    const back = clock === "own" ? 0 : CORRECTION_MS;
    if (times.some((v) => v > EPOCH_MS_END)) problem = "unit";
    else if (times.some((v, i) => i > 0 && v < (times[i - 1] ?? v) - back)) problem = "restart";
  }
  if (problem === undefined && times.length === 0) problem = "empty";
  return {
    times: problem === undefined ? [...times].sort((a, b) => a - b) : [],
    skipped: lines - times.length,
    clock,
    ...(problem === undefined ? {} : { problem }),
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

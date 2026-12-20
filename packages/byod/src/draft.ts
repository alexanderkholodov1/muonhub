/**
 * Draft device type from a detection and the person's mapping (spec 0098 FR4), and its validation
 * against the sample with the agent's own parser.
 */
import { v2 } from "@muonhub/shared";
import type { Detection } from "./detect.js";
import { createParser, type ParsedEvent } from "./parser.js";

export interface DraftInput {
  readonly id: string;
  readonly name: string;
  readonly authorUid: string;
  readonly detection: Detection;
  readonly fields: readonly v2.FieldMapping[];
  readonly baud?: number;
  readonly lineTerminator?: "LF" | "CRLF" | "CR";
  readonly channels?: number;
  readonly now: number;
  /** Set when the draft copies another type (FR8). */
  readonly forkedFrom?: { id: string; version: number };
}

/** Time source implied by the field mapped to `deviceTime` (host clock when there is none). */
export function timeSourceOf(fields: readonly v2.FieldMapping[]): v2.DeviceType["timeSource"] {
  const f = fields.find((x) => x.quantity === "deviceTime");
  if (f === undefined) return { kind: "host" };
  return { kind: f.unit === "s" ? "deviceS" : f.unit === "us" ? "deviceUs" : "deviceMs" };
}

/**
 * Dead-time semantics from the mapped field: a column that never decreases is read as cumulative,
 * otherwise per event; percent stays percent. Marked as a proposal through the field's flag.
 */
export function deadTimeOf(
  fields: readonly v2.FieldMapping[],
  detection: Detection,
): v2.DeviceType["deadTimeSemantics"] {
  const f = fields.find((x) => x.quantity === "deadTime");
  if (f === undefined) return { kind: "none" };
  if (f.unit === "percent") return { kind: "percent" };
  const unit = f.unit === "ms" || f.unit === "s" ? f.unit : "us";
  const col = detection.columns.find((c) => c.source === f.source);
  return col?.monotonic === true && !col.constant
    ? { kind: "cumulative", unit, unverified: true }
    : { kind: "perEvent", unit };
}

/** Builds a `draft` device type; throws with the schema's message when it is not valid. */
export function buildDraft(input: DraftInput): v2.DeviceType {
  const d = input.detection;
  const candidate = {
    schemaVersion: 2,
    id: input.id,
    version: 1,
    name: input.name,
    status: "draft",
    authorUid: input.authorUid,
    channels: input.channels ?? 1,
    transport: {
      baud: input.baud ?? 9600,
      lineTerminator: input.lineTerminator ?? "CRLF",
      encoding: "ascii",
    },
    parser: {
      kind: d.kind,
      ...(d.kind === "columns" ? { separator: d.separator ?? "whitespace" } : {}),
      ...(d.headerPattern === undefined ? {} : { headerPattern: d.headerPattern }),
      fields: [...input.fields],
    },
    timeSource: timeSourceOf(input.fields),
    counterSemantics: input.fields.some((f) => f.quantity === "eventId")
      ? "eventId"
      : "linePerEvent",
    deadTimeSemantics: deadTimeOf(input.fields, d),
    defaults: {},
    ...(input.forkedFrom === undefined ? {} : { forkedFrom: input.forkedFrom }),
    createdAt: input.now,
  };
  return v2.DeviceTypeSchema.parse(candidate);
}

type Range = { min: number; max: number };

export interface SampleValidation {
  readonly lines: number;
  readonly headers: number;
  readonly events: number;
  readonly malformed: readonly { line: number; text: string; reason: string }[];
  /** Events over data lines (events + malformed). */
  readonly parsedFraction: number;
  readonly ranges: Partial<Record<keyof ParsedEvent, Range>>;
  /** Reasons publishing is blocked; empty when the type may be published. */
  readonly problems: readonly string[];
}

/** Runs a device type over sample lines with the agent's parser (FR4). */
export function validateAgainstSample(
  type: v2.DeviceType,
  sample: readonly string[],
): SampleValidation {
  const parser = createParser(type);
  const lines = sample.map((l) => l.trim()).filter((l) => l.length > 0);
  let headers = 0;
  const events: ParsedEvent[] = [];
  const malformed: { line: number; text: string; reason: string }[] = [];
  lines.forEach((text, i) => {
    const r = parser.parse(text);
    if (r.kind === "header") headers += 1;
    else if (r.kind === "event") events.push(r.event);
    else malformed.push({ line: i + 1, text, reason: r.reason });
  });
  const ranges: Partial<Record<keyof ParsedEvent, Range>> = {};
  for (const e of events) {
    for (const [k, v] of Object.entries(e) as [keyof ParsedEvent, unknown][]) {
      const n =
        typeof v === "number"
          ? v
          : typeof v === "boolean"
            ? Number(v)
            : (v as { value?: number })?.value;
      if (typeof n !== "number") continue;
      const r = ranges[k];
      ranges[k] =
        r === undefined ? { min: n, max: n } : { min: Math.min(r.min, n), max: Math.max(r.max, n) };
    }
  }
  const dataLines = events.length + malformed.length;
  const parsedFraction = dataLines === 0 ? 0 : events.length / dataLines;
  const problems: string[] = [];
  if (dataLines === 0) problems.push("The sample has no data lines.");
  else if (parsedFraction < 0.8)
    problems.push(
      `Only ${(100 * parsedFraction).toFixed(0)} % of the data lines parse (at least 80 % needed).`,
    );
  if (type.timeSource.kind !== "host" && !events.some((e) => e.deviceTimeMs !== undefined))
    problems.push("The type reads time from the device, but no field gives the device time.");
  if (type.counterSemantics === "eventId") {
    const ids = events.flatMap((e) => (e.eventId === undefined ? [] : [e.eventId]));
    if (ids.length === 0)
      problems.push("The type counts with an event number, but no field gives it.");
    const drops = ids.filter((v, i) => i > 0 && v < ids[i - 1]!).length;
    if (drops > 0) problems.push(`The event number decreases ${drops} times in the sample.`);
  }
  if (!type.parser.fields.some((f) => f.quantity !== "ignored"))
    problems.push("No field is mapped to a quantity.");
  return {
    lines: lines.length,
    headers,
    events: events.length,
    malformed,
    parsedFraction,
    ranges,
    problems,
  };
}

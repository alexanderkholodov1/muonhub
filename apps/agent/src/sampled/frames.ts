/**
 * Frame parser of a sampled device type (spec 0097 FR11): one line = one time + one sample per
 * channel, read from the device type's declarative fields (`deviceTime` and `sample` quantities).
 * A line that cannot be read is `malformed` (counted, never a sample of 0).
 */
import type { v2 } from "@muonhub/shared";

export type FrameParse =
  | { kind: "frame"; ticks: number; values: number[] }
  | { kind: "header" }
  | { kind: "malformed"; reason: string };

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const SEPARATORS: Record<string, RegExp> = {
  whitespace: /[\t ]+/,
  tab: /\t/,
  comma: /,/,
  semicolon: /;/,
};
const TO_MS: Record<string, number> = { ms: 1, s: 1000, us: 0.001 };

export interface FrameParser {
  /** Milliseconds of one unit of the device's time column. */
  readonly msPerTick: number;
  readonly channels: number[];
  parse(text: string): FrameParse;
}

export function createFrameParser(type: v2.DeviceType): FrameParser {
  if (type.sampling === undefined) throw new Error(`device type ${type.id} is not a sampled type`);
  if (type.parser.kind !== "columns") throw new Error("sampled types use the columns parser");
  const time = type.parser.fields.find((f) => f.quantity === "deviceTime");
  const samples = type.parser.fields
    .filter((f) => f.quantity === "sample")
    .sort((a, b) => (a.channel ?? 0) - (b.channel ?? 0));
  if (time === undefined || typeof time.source !== "number" || TO_MS[time.unit] === undefined) {
    throw new Error("a sampled type needs a numeric deviceTime column in ms, s or us");
  }
  if (samples.length !== type.sampling.components.length) {
    throw new Error("one sample column per declared component");
  }
  const timeCol = time.source;
  const timeScale = TO_MS[time.unit] as number;
  const cols = samples.map((f) => {
    if (typeof f.source !== "number") throw new Error("sample columns are numeric indices");
    return f.source;
  });
  const header =
    type.parser.headerPattern === undefined ? null : new RegExp(type.parser.headerPattern);
  const sep =
    SEPARATORS[type.parser.separator ?? "whitespace"] ?? (SEPARATORS["whitespace"] as RegExp);
  const needed = Math.max(timeCol, ...cols) + 1;
  return {
    msPerTick: timeScale,
    channels: samples.map((f, i) => f.channel ?? i),
    parse(raw) {
      const text = raw.trim();
      if (text.length === 0) return { kind: "malformed", reason: "empty line" };
      if (text.startsWith("#") || (header !== null && header.test(text))) return { kind: "header" };
      const tokens = text.split(sep).filter((t) => t.length > 0);
      if (tokens.length < needed) {
        return {
          kind: "malformed",
          reason: `expected at least ${needed} columns, got ${tokens.length}`,
        };
      }
      const num = (i: number): number | undefined => {
        const t = tokens[i] as string;
        return NUMBER.test(t) ? Number(t) : undefined;
      };
      const t = num(timeCol);
      if (t === undefined) return { kind: "malformed", reason: "time column is not a number" };
      const values: number[] = [];
      for (const c of cols) {
        const v = num(c);
        if (v === undefined) return { kind: "malformed", reason: `column ${c} is not a number` };
        values.push(v);
      }
      return { kind: "frame", ticks: t, values };
    },
  };
}

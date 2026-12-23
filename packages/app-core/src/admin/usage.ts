/**
 * Pure helpers of the usage section (spec 0099 FR2–FR3): stored readings into the operations
 * model, and the figures' formatting.
 */
import type { v2 } from "@muonhub/shared";
import { v2 as dp } from "@muonhub/data-provider";
import { RESOURCE_IDS, limitOf, type Reading, type ResourceId } from "@muonhub/operations";

// The stored figure ids and the operations model's ids are the same set; this fails to compile if
// either list changes without the other.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const sameIds: Same<v2.UsageResource, ResourceId> = true;
void sameIds;

export function toReadings(stored: readonly v2.UsageReading[]): Reading[] {
  return stored.map((r) => ({ takenAt: r.takenAt, values: r.values }));
}

const BYTE_UNITS = ["B", "kB", "MB", "GB", "TB"] as const;

/** Decimal units (the console's): 1 kB = 1000 B. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (Math.abs(value) >= 1000 && unit < BYTE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
}

export function formatFigure(resource: ResourceId, value: number): string {
  return limitOf(resource).unit === "bytes"
    ? formatBytes(value)
    : Math.round(value).toLocaleString("en-US");
}

export const formatPercent = (fraction: number): string => `${(fraction * 100).toFixed(1)} %`;

/** `YYYY-MM-DDTHH:MM` in UTC, for `datetime-local` inputs that the page labels as UTC. */
export const toUtcInput = (ms: number): string => new Date(ms).toISOString().slice(0, 16);

/** Parses a `datetime-local` value as UTC; NaN when empty or invalid. */
export const fromUtcInput = (value: string): number =>
  value === "" ? Number.NaN : Date.parse(`${value}:00Z`);

/**
 * Parses a figure typed by an admin: a plain number, or a number with a decimal byte unit as the
 * console shows it ("1.2 GB", "350 MB"). Undefined when empty; NaN when unreadable.
 */
export function parseFigure(text: string): number | undefined {
  const s = text.trim().replace(/,/g, "");
  if (s === "") return undefined;
  const m = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)?$/i.exec(s);
  if (m === null) return Number.NaN;
  const factor = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12 }[
    (m[2] ?? "b").toLowerCase() as "b" | "kb" | "mb" | "gb" | "tb"
  ];
  return Number(m[1]) * factor;
}

/** A reading typed by an admin, ready to store; or the figure that cannot be read, or that there is none. */
export function readingFrom(o: {
  readonly field: (name: string) => string;
  readonly recordedBy: string;
  readonly now: number;
}):
  | v2.UsageReading
  | { readonly problem: "bad-figure"; readonly resource: ResourceId }
  | { readonly problem: "empty" } {
  const values: Partial<Record<v2.UsageResource, number>> = {};
  for (const id of RESOURCE_IDS) {
    const v = parseFigure(o.field(id));
    if (v === undefined) continue;
    if (!Number.isFinite(v)) return { problem: "bad-figure", resource: id };
    values[id] = v;
  }
  if (Object.keys(values).length === 0) return { problem: "empty" };
  const note = o.field("note").trim();
  const takenAt = fromUtcInput(o.field("takenAt"));
  return {
    schemaVersion: 2,
    id: dp.newOperationsId(),
    takenAt: Number.isFinite(takenAt) ? takenAt : o.now,
    source: "console",
    recordedBy: o.recordedBy,
    values,
    ...(note === "" ? {} : { note }),
  };
}

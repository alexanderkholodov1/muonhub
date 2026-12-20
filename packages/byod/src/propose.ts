/**
 * Proposed mapping of detected columns to canonical quantities (spec 0098 FR3). Every proposal is
 * marked `unverified` until a person confirms it; a column with no clear meaning is `ignored`,
 * never guessed.
 */
import type { v2 } from "@muonhub/shared";
import type { ColumnStat } from "./detect.js";

export interface Proposal {
  readonly field: v2.FieldMapping;
  /** Why it was proposed (shown to the person). */
  readonly reason: string;
}

/** Unit written in brackets or parentheses in a column name, e.g. "TimeStamp[ms]" → "ms". */
function unitInName(name: string): string | null {
  const m = /[[(]\s*([^\])]+?)\s*[\])]/.exec(name);
  return m === null ? null : m[1]!.toLowerCase().replace("µ", "u");
}

const timeUnit = (u: string | null, c: ColumnStat): v2.FieldMapping["unit"] => {
  if (u === "ms" || u === "s" || u === "us") return u;
  return c.integer ? "ms" : "s";
};

function byName(c: ColumnStat, name: string): Proposal | null {
  const n = name.toLowerCase();
  const u = unitInName(name);
  const src = c.source;
  const p = (
    quantity: v2.CanonicalQuantity,
    unit: v2.FieldMapping["unit"],
    reason: string,
  ): Proposal => ({ field: { source: src, quantity, unit, unverified: true }, reason });
  if (/temp/.test(n)) return p("temperature", "degC", `name "${name}"`);
  if (/press/.test(n)) {
    const unit = u === "hpa" ? "hPa" : u === "pa" ? "Pa" : (c.max ?? 0) > 2000 ? "Pa" : "hPa";
    return p("pressure", unit, `name "${name}", values up to ${c.max ?? "?"}`);
  }
  if (/dead/.test(n)) {
    const unit = u === "ms" || u === "s" || u === "us" ? u : u === "%" ? "percent" : "us";
    return p("deadTime", unit, `name "${name}"`);
  }
  if (/coinc|flag/.test(n)) return p("coincidenceFlag", "flag", `name "${name}"`);
  if (/time|millis|stamp|clock/.test(n) && c.numeric)
    return p("deviceTime", timeUnit(u, c), `name "${name}"`);
  if (/^(event|events|evt|count|n|id)\b/.test(n) && c.integer)
    return p("eventId", "count", `name "${name}"`);
  if (/sipm|amp|mv|volt/.test(n) && c.numeric)
    return p("amplitude", u === "v" ? "V" : "mV", `name "${name}"`);
  if (/adc/.test(n) && c.numeric) return p("adc", "adc", `name "${name}"`);
  return null;
}

/** Proposes one field per column; only the first column per single-valued quantity keeps it. */
export function proposeMappings(columns: readonly ColumnStat[]): Proposal[] {
  const taken = new Set<v2.CanonicalQuantity>();
  const out: Proposal[] = [];
  const ignored = (c: ColumnStat, reason: string): Proposal => ({
    field: { source: c.source, quantity: "ignored", unit: "none" },
    reason,
  });
  for (const c of columns) {
    if (!c.numeric) {
      out.push(ignored(c, c.constant ? "constant text" : "not numeric"));
      continue;
    }
    let p = c.name === undefined ? null : byName(c, c.name);
    if (p === null && c.monotonic && !c.constant) {
      // Without a name, only counters and clocks are recognised from their values.
      if (!taken.has("eventId") && c.integer && (c.medianStep ?? Infinity) <= 2)
        p = {
          field: { source: c.source, quantity: "eventId", unit: "count", unverified: true },
          reason: "monotonic integer counting up by about 1",
        };
      else if (!taken.has("deviceTime"))
        p = {
          field: {
            source: c.source,
            quantity: "deviceTime",
            unit: timeUnit(null, c),
            unverified: true,
          },
          reason: "monotonic, increasing faster than a counter",
        };
    }
    if (p === null || (taken.has(p.field.quantity) && p.field.quantity !== "ignored")) {
      out.push(ignored(c, p === null ? "no clear meaning" : `second ${p.field.quantity} column`));
      continue;
    }
    taken.add(p.field.quantity);
    out.push(p);
  }
  return out;
}

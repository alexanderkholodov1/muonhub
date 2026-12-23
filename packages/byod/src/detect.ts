/**
 * Format detection from sample lines (spec 0098 FR2): the parser kind, the column separator, the
 * header lines and the names they give, and statistics per column. Pure; nothing is guessed that
 * the sample does not show.
 */

export type Separator = "whitespace" | "tab" | "comma" | "semicolon";
export type ParserKind = "columns" | "json" | "keyValue";

export interface ColumnStat {
  /** Column index (columns) or key (json, keyValue). */
  readonly source: number | string;
  /** Name from the header line, when there is one for this column. */
  readonly name?: string;
  readonly numeric: boolean;
  readonly integer: boolean;
  /** Never decreases over the sample (a counter or a clock). */
  readonly monotonic: boolean;
  readonly constant: boolean;
  readonly distinct: number;
  readonly min?: number;
  readonly max?: number;
  readonly mean?: number;
  /** Median step between consecutive values (monotonic columns). */
  readonly medianStep?: number;
}

export interface Detection {
  readonly kind: ParserKind;
  readonly separator?: Separator;
  /** Lines treated as headers or comments. */
  readonly headerLines: readonly string[];
  /** Regular expression (source) that recognises the non-comment header lines, if any. */
  readonly headerPattern?: string;
  /** Lines with the data shape. */
  readonly dataLines: readonly string[];
  /** Non-header lines that do not have the data shape. */
  readonly offShape: number;
  readonly columns: readonly ColumnStat[];
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const SPLIT: Record<Separator, RegExp> = {
  whitespace: /[\t ]+/,
  tab: /\t/,
  comma: /,/,
  semicolon: /;/,
};
const isNumber = (t: string): boolean => NUMBER.test(t.trim());
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function splitColumns(line: string, sep: Separator): string[] {
  // A delimiter keeps empty cells (a missing value stays in its column); whitespace has none.
  const tokens = line
    .trim()
    .split(SPLIT[sep])
    .map((t) => t.trim());
  return sep === "whitespace" ? tokens.filter((t) => t.length > 0) : tokens;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Statistics of one column's raw values (strings). */
export function columnStat(
  source: number | string,
  raw: readonly string[],
  name?: string,
): ColumnStat {
  const numeric = raw.length > 0 && raw.every(isNumber);
  const distinct = new Set(raw).size;
  const base = {
    source,
    ...(name === undefined ? {} : { name }),
    numeric,
    distinct,
    constant: distinct <= 1,
  };
  if (!numeric) return { ...base, integer: false, monotonic: false };
  const v = raw.map(Number);
  const monotonic = v.every((x, i) => i === 0 || x >= v[i - 1]!);
  const steps = v.slice(1).map((x, i) => x - v[i]!);
  return {
    ...base,
    integer: v.every(Number.isInteger),
    monotonic,
    min: Math.min(...v),
    max: Math.max(...v),
    mean: v.reduce((a, b) => a + b, 0) / v.length,
    ...(monotonic && steps.length > 0 ? { medianStep: median(steps) } : {}),
  };
}

function asJson(line: string): Record<string, unknown> | null {
  try {
    const o: unknown = JSON.parse(line);
    return typeof o === "object" && o !== null && !Array.isArray(o)
      ? (o as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** "KEY value KEY value …" with non-numeric keys and numeric values. */
function asKeyValue(line: string): Map<string, string> | null {
  const t = line.trim().split(/[\t ]+/);
  if (t.length < 2 || t.length % 2 !== 0) return null;
  const m = new Map<string, string>();
  for (let i = 0; i < t.length; i += 2) {
    const k = t[i]!;
    const v = t[i + 1]!;
    if (isNumber(k) || !isNumber(v)) return null;
    m.set(k, v);
  }
  return m;
}

function byKey(rows: readonly Map<string, string>[]): ColumnStat[] {
  const keys = [...new Set(rows.flatMap((r) => [...r.keys()]))];
  return keys.map((k) =>
    columnStat(
      k,
      rows.flatMap((r) => (r.has(k) ? [r.get(k)!] : [])),
      k,
    ),
  );
}

/** Detects how a detector's lines are written. */
export function detectFormat(input: readonly string[]): Detection {
  const lines = input.map((l) => l.trim()).filter((l) => l.length > 0);
  const comments = lines.filter((l) => l.startsWith("#"));
  const rest = lines.filter((l) => !l.startsWith("#"));
  const share = (ok: number): number => (rest.length === 0 ? 0 : ok / rest.length);

  const json = rest.map(asJson);
  if (share(json.filter((o) => o !== null).length) >= 0.8) {
    const rows = json.flatMap((o) =>
      o === null
        ? []
        : [
            new Map(
              Object.entries(o).flatMap(([k, v]) =>
                typeof v === "number" || typeof v === "string" ? [[k, String(v)] as const] : [],
              ),
            ),
          ],
    );
    return {
      kind: "json",
      headerLines: comments,
      dataLines: rest.filter((_, i) => json[i] !== null),
      offShape: json.filter((o) => o === null).length,
      columns: byKey(rows),
    };
  }

  const kv = rest.map(asKeyValue);
  if (share(kv.filter((m) => m !== null).length) >= 0.8) {
    return {
      kind: "keyValue",
      headerLines: comments,
      dataLines: rest.filter((_, i) => kv[i] !== null),
      offShape: kv.filter((m) => m === null).length,
      columns: byKey(kv.filter((m): m is Map<string, string> => m !== null)),
    };
  }

  // Columns: the separator whose most frequent column count (> 1) covers the most lines; a
  // delimiter other than whitespace wins ties (it can carry empty or spaced values).
  const order: Separator[] = ["tab", "comma", "semicolon", "whitespace"];
  let best: { sep: Separator; count: number; covered: number } | null = null;
  for (const sep of order) {
    const counts = new Map<number, number>();
    for (const l of rest) {
      const n = splitColumns(l, sep).length;
      if (n > 1) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    for (const [count, covered] of counts) {
      if (best === null || covered > best.covered) best = { sep, count, covered };
    }
  }
  const sep = best?.sep ?? "whitespace";
  const count = best?.count ?? 1;
  const rows = rest.map((l) => splitColumns(l, sep));
  const shaped = rows.map((r) => r.length === count);
  // Header lines: leading non-comment lines that are mostly words where the data is numeric.
  const firstData = rows.findIndex(
    (r, i) => shaped[i] && r.filter(isNumber).length >= Math.ceil(r.length / 2),
  );
  const leading = firstData <= 0 ? [] : rest.slice(0, firstData);
  // A header may be spaced while the data is tabbed (MuNRa): fall back to whitespace when the
  // separator does not split it.
  const headerRows = leading.map((l) => {
    const cells = splitColumns(l, sep);
    return cells.length > 1 ? cells : splitColumns(l, "whitespace");
  });
  const names = headerRows.length > 0 ? headerRows[headerRows.length - 1]! : null;
  const data = rows.filter((r, i) => shaped[i] && i >= Math.max(firstData, 0));
  const dataLines = rest.filter((_, i) => shaped[i] && i >= Math.max(firstData, 0));
  const firstTokens = [...new Set(headerRows.map((r) => r[0]).filter((t) => t !== undefined))];
  return {
    kind: "columns",
    separator: sep,
    headerLines: [...comments, ...leading],
    ...(firstTokens.length === 0
      ? {}
      : { headerPattern: `^\\s*(?:${firstTokens.map((t) => escape(t!)).join("|")})` }),
    dataLines,
    offShape: rest.length - leading.length - dataLines.length,
    columns: Array.from({ length: count }, (_, i) =>
      columnStat(
        i,
        data.map((r) => r[i]!),
        names?.[i],
      ),
    ),
  };
}

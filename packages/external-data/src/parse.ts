/**
 * Parsers for what each source publishes (spec 0100 FR2). Each checks the shape it expects and
 * throws `ExternalDataError("unexpected-shape")` otherwise; numbers are taken only when they are
 * numbers (JSON) or decimal literals (text), and missing markers are counted, never turned into 0.
 */
import { z } from "zod";
import {
  ExternalDataError,
  HOUR_MS,
  type ExternalEvent,
  type ExternalPoint,
  type ExternalSeries,
} from "./types.js";

const MAX_TEXT = 5_000_000;

function shape<T>(schema: z.ZodType<T>, input: unknown, what: string): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new ExternalDataError("unexpected-shape", `not ${what}`);
  return r.data;
}

function utc(text: string): number {
  // Sources write UTC with or without the zone; a time without one is read as UTC.
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(" ", "T")}Z`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new ExternalDataError("unexpected-shape", `bad time ${text}`);
  return ms;
}

function finish(
  base: Omit<ExternalSeries, "points" | "skipped">,
  raw: readonly { t: number; v: number | null }[],
): ExternalSeries {
  const points: ExternalPoint[] = [];
  let skipped = 0;
  const seen = new Set<number>();
  for (const p of raw) {
    if (p.v === null || !Number.isFinite(p.v) || seen.has(p.t)) {
      skipped += 1;
      continue;
    }
    seen.add(p.t);
    points.push({ t: p.t, v: p.v });
  }
  if (points.length === 0) throw new ExternalDataError("empty", `no ${base.key} values`);
  points.sort((a, b) => a.t - b.t);
  return { ...base, points, skipped };
}

/** Kp goes from 0 to 9; services print −1 for a value they do not have yet. */
const kpValue = (v: number | null | undefined): number | null =>
  v === null || v === undefined || v < 0 || v > 9 ? null : v;

const SwpcKp = z.array(z.looseObject({ time_tag: z.string(), Kp: z.number().nullable() })).min(1);

/** NOAA SWPC `products/noaa-planetary-k-index.json` (objects with `time_tag` and `Kp`). */
export function parseSwpcKp(input: unknown): ExternalSeries {
  const rows = shape(SwpcKp, input, "the SWPC planetary K index");
  return finish(
    { source: "swpcKp", key: "Kp", unit: "index", cadenceMs: 3 * HOUR_MS },
    rows.map((r) => ({ t: utc(r.time_tag), v: kpValue(r.Kp) })),
  );
}

const GfzKp = z
  .looseObject({ Kp: z.array(z.number()), datetime: z.array(z.string()) })
  .refine((d) => d.Kp.length === d.datetime.length && d.Kp.length > 0);

/** GFZ Potsdam JSON API (`/app/json/?index=Kp`): parallel `Kp` and `datetime` arrays. */
export function parseGfzKp(input: unknown): ExternalSeries {
  const d = shape(GfzKp, input, "the GFZ Kp JSON");
  return finish(
    { source: "gfzKp", key: "Kp", unit: "index", cadenceMs: 3 * HOUR_MS },
    d.datetime.map((t, i) => ({ t: utc(t), v: kpValue(d.Kp[i]) })),
  );
}

const DonkiGst = z.array(
  z.looseObject({
    gstID: z.string().min(1),
    startTime: z.string(),
    allKpIndex: z
      .array(z.looseObject({ kpIndex: z.number(), observedTime: z.string() }))
      .nullable()
      .optional(),
    link: z.string().url().optional(),
  }),
);

/** NASA DONKI `GST` list: one event per geomagnetic storm. An empty list is a valid answer. */
export function parseDonkiGst(input: unknown): ExternalEvent[] {
  const rows = shape(DonkiGst, input, "a DONKI storm list");
  return rows
    .map((r): ExternalEvent => {
      const kps = (r.allKpIndex ?? []).map((k) => k.kpIndex).filter((k) => k >= 0 && k <= 9);
      return {
        source: "donkiGst",
        kind: "geomagneticStorm",
        id: r.gstID,
        start: utc(r.startTime),
        ...(kps.length === 0 ? {} : { maxKp: Math.max(...kps) }),
        ...(r.link === undefined ? {} : { link: r.link }),
      };
    })
    .sort((a, b) => a.start - b.start);
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const NMDB_ROW = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d);(.*)$/;

/**
 * NMDB NEST ASCII output: `#` comments, a line of station codes, then `time;v1;v2…` rows. A station
 * without a single value in the range comes with no points, after the others; it does not spoil them.
 */
export function parseNmdbAscii(text: string): ExternalSeries[] {
  if (text.length > MAX_TEXT) throw new ExternalDataError("too-large", "file too large");
  let stations: string[] | null = null;
  const rows: { t: number; values: string[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = NMDB_ROW.exec(line);
    if (m === null) {
      if (stations === null && /^[A-Z0-9]{3,6}(\s+[A-Z0-9]{3,6})*$/.test(line)) {
        stations = line.split(/\s+/);
        continue;
      }
      throw new ExternalDataError("unexpected-shape", `not an NMDB line: ${line.slice(0, 40)}`);
    }
    rows.push({ t: utc(m[1]!), values: m[2]!.split(";").map((v) => v.trim()) });
  }
  if (stations === null) throw new ExternalDataError("unexpected-shape", "no station line");
  const names = stations;
  if (rows.some((r) => r.values.length !== names.length)) {
    throw new ExternalDataError("unexpected-shape", "rows do not match the stations");
  }
  const cadenceMs = cadenceOf(rows.map((r) => r.t));
  const all = names.map((key, j): ExternalSeries => {
    const base = { source: "nmdb", key, unit: "counts/s", cadenceMs } as const;
    const raw = rows.map((r) => {
      const v = r.values[j]!;
      return { t: r.t, v: NUMBER.test(v) ? Number(v) : null };
    });
    return raw.some((r) => r.v !== null && Number.isFinite(r.v))
      ? finish(base, raw)
      : { ...base, points: [], skipped: raw.length };
  });
  const live = all.filter((s) => s.points.length > 0);
  if (live.length === 0) throw new ExternalDataError("empty", "no station has values");
  return [...live, ...all.filter((s) => s.points.length === 0)];
}

function cadenceOf(ts: readonly number[]): number {
  const steps = ts
    .slice(1)
    .map((t, i) => t - ts[i]!)
    .filter((d) => d > 0)
    .sort((a, b) => a - b);
  return steps.length === 0 ? HOUR_MS : steps[Math.floor(steps.length / 2)]!;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DST_MISSING = 9999;

/**
 * WDC Kyoto monthly Dst table (the page's text, as printed): a `MONTH YEAR` line, then one row per
 * day with 24 hourly values; column h is the hour from h−1 to h UT. 9999 marks a missing hour.
 */
export function parseKyotoDst(text: string): ExternalSeries {
  if (text.length > MAX_TEXT) throw new ExternalDataError("too-large", "file too large");
  let month: { y: number; m: number } | null = null;
  const raw: { t: number; v: number | null }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*([A-Z]{3})[A-Z]*\s+(\d{4})\s*$/.exec(line);
    if (head !== null && MONTHS.includes(head[1]!)) {
      month = { y: Number(head[2]), m: MONTHS.indexOf(head[1]!) };
      continue;
    }
    const row = /^\s?(\d{1,2})\s+(-?\d.*)$/.exec(line);
    if (row === null || month === null) continue;
    // Values are 4 characters wide and may touch: "-33-131" is two, "99999999" two missing hours.
    const values = (row[2]!.match(/-?\d+/g) ?? []).flatMap((run) => {
      const cut: string[] = [];
      let rest = run;
      for (; rest.replace("-", "").length > 4; rest = rest.slice(0, -4))
        cut.unshift(rest.slice(-4));
      return [rest, ...cut];
    });
    if (values.length !== 24) {
      throw new ExternalDataError("unexpected-shape", `day ${row[1]} has ${values.length} hours`);
    }
    const day = Number(row[1]);
    values.forEach((v, h) => {
      const n = Number(v);
      raw.push({ t: Date.UTC(month!.y, month!.m, day, h), v: n === DST_MISSING ? null : n });
    });
  }
  if (month === null) throw new ExternalDataError("unexpected-shape", "no month line");
  return finish({ source: "kyotoDst", key: "Dst", unit: "nT", cadenceMs: HOUR_MS }, raw);
}

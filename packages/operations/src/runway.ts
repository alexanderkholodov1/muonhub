/**
 * Usage status and runway from readings (spec 0099 FR2). Deterministic: every figure carries the
 * readings it came from; where the data cannot tell (one reading, no growth, too early in the
 * month), the answer is `null`, never a guess.
 */
import {
  DEFAULT_THRESHOLDS,
  limitOf,
  RESOURCE_IDS,
  statusOf,
  type ResourceId,
  type Status,
  type Thresholds,
} from "./limits.js";

export const DAY_MS = 86_400_000;
/** Readings older than this, counted back from the newest, are left out of a store's trend. */
export const TREND_WINDOW_MS = 30 * DAY_MS;

/** One reading: some of the figures, as read at `takenAt` (epoch ms). */
export interface Reading {
  readonly takenAt: number;
  readonly values: Readonly<Partial<Record<ResourceId, number>>>;
}

interface Point {
  readonly t: number;
  readonly v: number;
}

function pointsOf(resource: ResourceId, readings: readonly Reading[]): Point[] {
  const out: Point[] = [];
  for (const r of readings) {
    const v = r.values[resource];
    if (v !== undefined && Number.isFinite(v) && v >= 0) out.push({ t: r.takenAt, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Least-squares slope (value per ms); null with fewer than two distinct times. */
export function slope(points: readonly Point[]): number | null {
  if (points.length < 2) return null;
  const n = points.length;
  const mt = points.reduce((s, p) => s + p.t, 0) / n;
  const mv = points.reduce((s, p) => s + p.v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.t - mt) ** 2;
    sxy += (p.t - mt) * (p.v - mv);
  }
  return sxx === 0 ? null : sxy / sxx;
}

interface UsageBase {
  readonly resource: ResourceId;
  readonly limit: number;
  /** The newest reading of this resource. */
  readonly latest: Point;
  readonly fraction: number;
  readonly status: Status;
}

export interface StoreUsage extends UsageBase {
  readonly kind: "store";
  /** Growth per day from the trend; null with one reading. */
  readonly growthPerDay: number | null;
  /** Days from the newest reading until the limit; 0 when already reached; null when not growing. */
  readonly daysToLimit: number | null;
  /** The readings the trend used and their time span. */
  readonly trend: { readonly readings: number; readonly from: number; readonly to: number };
}

export interface CounterUsage extends UsageBase {
  readonly kind: "counter";
  readonly period: "day" | "month" | "peak";
  /** False when the newest reading belongs to an earlier day or month than `now`. */
  readonly current: boolean;
  /** Monthly counters only: the month's total at the average daily rate so far. */
  readonly projected: number | null;
  readonly projectedStatus: Status | null;
}

export type Usage = StoreUsage | CounterUsage;

const utcDay = (t: number): number => Math.floor(t / DAY_MS);
function utcMonthStart(t: number): number {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
function utcMonthDays(t: number): number {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

/** The usage of one resource, or null when no reading has it. */
export function usageOf(
  resource: ResourceId,
  readings: readonly Reading[],
  now: number,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): Usage | null {
  const points = pointsOf(resource, readings);
  const latest = points.at(-1);
  if (latest === undefined) return null;
  const { limit, period } = limitOf(resource);
  const fraction = latest.v / limit;
  const status = statusOf(fraction, thresholds);

  if (period === "total") {
    const window = points.filter((p) => p.t >= latest.t - TREND_WINDOW_MS);
    const perMs = slope(window);
    const growthPerDay = perMs === null ? null : perMs * DAY_MS;
    let daysToLimit: number | null;
    if (latest.v >= limit) daysToLimit = 0;
    else if (growthPerDay === null || growthPerDay <= 0) daysToLimit = null;
    else daysToLimit = (limit - latest.v) / growthPerDay;
    const first = window[0] ?? latest;
    return {
      kind: "store",
      resource,
      limit,
      latest,
      fraction,
      status,
      growthPerDay,
      daysToLimit,
      trend: { readings: window.length, from: first.t, to: latest.t },
    };
  }

  let current: boolean;
  let projected: number | null = null;
  if (period === "day") current = utcDay(latest.t) === utcDay(now);
  else if (period === "month") {
    current = utcMonthStart(latest.t) === utcMonthStart(now);
    const elapsedDays = (latest.t - utcMonthStart(latest.t)) / DAY_MS;
    // Under one day into the month the rate says nothing yet.
    if (elapsedDays >= 1) projected = (latest.v / elapsedDays) * utcMonthDays(latest.t);
  } else current = true;
  return {
    kind: "counter",
    resource,
    period,
    limit,
    latest,
    fraction,
    status,
    current,
    projected,
    projectedStatus: projected === null ? null : statusOf(projected / limit, thresholds),
  };
}

/** Every resource that has at least one reading, in the order of the limits table. */
export function summarize(
  readings: readonly Reading[],
  now: number,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): Usage[] {
  const out: Usage[] = [];
  for (const id of RESOURCE_IDS) {
    const u = usageOf(id, readings, now, thresholds);
    if (u !== null) out.push(u);
  }
  return out;
}

/** The worst status among the usages (a projection counts), or null when there is nothing. */
export function overallStatus(usages: readonly Usage[]): Status | null {
  const rank: Record<Status, number> = { healthy: 0, warning: 1, critical: 2 };
  let worst: Status | null = null;
  for (const u of usages) {
    const candidates: Status[] = [u.status];
    if (u.kind === "counter" && u.current && u.projectedStatus !== null) {
      candidates.push(u.projectedStatus);
    }
    for (const s of candidates) if (worst === null || rank[s] > rank[worst]) worst = s;
  }
  return worst;
}

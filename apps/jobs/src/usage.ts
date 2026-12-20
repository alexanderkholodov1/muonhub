/**
 * Usage job (spec 0105 FR4), the pure part: which Cloud Monitoring metric measures which free
 * limit, and the query that has Monitoring itself reduce every series of it to one figure over the
 * limit's window (one bucket: `alignmentPeriod` = the window; the series summed across). Metric
 * names from the Firebase and Google Cloud documentation (2026-12-20);
 * `network/active_connections` is confirmed at the first real run. Resources without a metric stay
 * typed from the console, and a metric that returns nothing is left out, never written as 0.
 */
import { v2 } from "@muonhub/shared";

export type Aligner = "ALIGN_SUM" | "ALIGN_MAX";
export type Window = "day" | "month" | "last24h";

export interface MetricSource {
  resource: v2.UsageResource;
  type: string;
  aligner: Aligner;
  window: Window;
}

export const METRICS: readonly MetricSource[] = [
  {
    resource: "rtdbStorageBytes",
    type: "firebasedatabase.googleapis.com/storage/total_bytes",
    aligner: "ALIGN_MAX",
    window: "last24h",
  },
  {
    resource: "rtdbDownloadBytesMonth",
    type: "firebasedatabase.googleapis.com/network/sent_bytes_count",
    aligner: "ALIGN_SUM",
    window: "month",
  },
  {
    resource: "rtdbConnectionsPeak",
    type: "firebasedatabase.googleapis.com/network/active_connections",
    aligner: "ALIGN_MAX",
    window: "month",
  },
  {
    resource: "firestoreReadsDay",
    type: "firestore.googleapis.com/document/read_ops_count",
    aligner: "ALIGN_SUM",
    window: "day",
  },
  {
    resource: "firestoreWritesDay",
    type: "firestore.googleapis.com/document/write_ops_count",
    aligner: "ALIGN_SUM",
    window: "day",
  },
  {
    resource: "firestoreDeletesDay",
    type: "firestore.googleapis.com/document/delete_ops_count",
    aligner: "ALIGN_SUM",
    window: "day",
  },
];

/** Resources no metric covers: typed from the console (spec 0099). */
export const CONSOLE_ONLY: readonly v2.UsageResource[] = [
  "firestoreStorageBytes",
  "firestoreEgressBytesMonth",
  "hostingStorageBytes",
  "hostingTransferBytesDay",
  "authMonthlyActiveUsers",
];

/** Midnight in Los Angeles (the free quotas' day) before `now`, as epoch ms. */
export function pacificMidnight(now: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const sinceMidnight = (get("hour") * 3600 + get("minute") * 60 + get("second")) * 1000;
  return Math.floor((now - sinceMidnight) / 1000) * 1000;
}

export function windowStart(window: Window, now: number): number {
  if (window === "day") return pacificMidnight(now);
  if (window === "month") {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }
  return now - 86_400_000;
}

/** The `projects.timeSeries.list` query string for one metric. */
export function monitoringQuery(src: MetricSource, now: number): URLSearchParams {
  const end = Math.floor(now / 1000) * 1000;
  const start = windowStart(src.window, end);
  const seconds = Math.max(60, Math.round((end - start) / 1000));
  return new URLSearchParams({
    filter: `metric.type = "${src.type}"`,
    "interval.startTime": new Date(start).toISOString(),
    "interval.endTime": new Date(end).toISOString(),
    "aggregation.alignmentPeriod": `${String(seconds)}s`,
    "aggregation.perSeriesAligner": src.aligner,
    "aggregation.crossSeriesReducer": "REDUCE_SUM",
    view: "FULL",
  });
}

interface TimeSeriesResponse {
  timeSeries?: { points?: { value?: { int64Value?: string; doubleValue?: number } }[] }[];
}

/** The one figure of a reduced response; null when Monitoring has no data. */
export function figureOf(response: unknown): number | null {
  const point = (response as TimeSeriesResponse | null)?.timeSeries?.[0]?.points?.[0]?.value;
  if (point === undefined) return null;
  const v = point.int64Value !== undefined ? Number(point.int64Value) : point.doubleValue;
  return v === undefined || !Number.isFinite(v) ? null : v;
}

export function usageReading(
  values: Partial<Record<v2.UsageResource, number>>,
  missing: readonly string[],
  now: number,
): v2.UsageReading {
  const note = missing.length === 0 ? undefined : `no data: ${missing.join(", ")}`.slice(0, 200);
  return v2.UsageReadingSchema.parse({
    schemaVersion: 2,
    id: `monitoring-${String(now)}`,
    takenAt: now,
    source: "monitoring",
    recordedBy: "jobs",
    values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v)])),
    ...(note === undefined ? {} : { note }),
  });
}

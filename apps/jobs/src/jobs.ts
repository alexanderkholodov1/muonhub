/**
 * The three jobs over a {@link JobsStore} (spec 0105). Each one prints what it finds; only `apply`
 * writes (FR6).
 */
import { v2 } from "@muonhub/shared";
import { dayFindings, mirrorFindings, yesterday, type Finding } from "./integrity.js";
import { silenceDeliveries } from "./silence.js";
import type { JobsStore } from "./store.js";
import { CONSOLE_ONLY, METRICS, figureOf, monitoringQuery, usageReading } from "./usage.js";

export interface RunOptions {
  apply: boolean;
  now: number;
  log: (line: string) => void;
}

export async function runSilence(
  store: JobsStore,
  o: RunOptions & { thresholdMs?: number },
): Promise<number> {
  const streams = await store.streams();
  const lastMinute = new Map<string, number | undefined>();
  for (const s of streams) {
    if (s.status === "active" && s.origin !== "import")
      lastMinute.set(s.id, await store.lastMinute(s.id));
  }
  const deliveries = silenceDeliveries({
    streams,
    lastMinute,
    now: o.now,
    ...(o.thresholdMs === undefined ? {} : { thresholdMs: o.thresholdMs }),
  });
  let sent = 0;
  for (const d of deliveries) {
    const n = d.notification as Extract<v2.Notification, { kind: "silence" }>;
    const since = new Date(n.since).toISOString();
    if (!o.apply) {
      o.log(`would tell ${d.uid}: stream ${n.streamId} silent since ${since}`);
    } else if (await store.notify(d.uid, n)) {
      sent += 1;
      o.log(`told ${d.uid}: stream ${n.streamId} silent since ${since}`);
    }
  }
  o.log(`${String(deliveries.length)} silent stream(s); ${String(sent)} notification(s) sent`);
  return sent;
}

export async function runIntegrity(store: JobsStore, o: RunOptions): Promise<Finding[]> {
  const { day, from, to } = yesterday(o.now);
  const streams = await store.streams();
  const findings: Finding[] = [];
  for (const s of streams) {
    findings.push(
      ...dayFindings(
        s.id,
        await store.dayMinutes(s.id, from, to),
        await store.daySummary(s.id, day),
      ),
    );
  }
  findings.push(...mirrorFindings(await store.mirrors(), new Map(streams.map((s) => [s.id, s]))));
  for (const f of findings) o.log(`${day} ${f.streamId}: ${f.what}`);
  o.log(
    `${day}: ${String(streams.length)} stream(s) checked, ${String(findings.length)} finding(s)`,
  );
  if (findings.length > 0) {
    const notification = v2.NotificationSchema.parse({
      schemaVersion: 2,
      id: `integrity-${day}`,
      kind: "integrity",
      day,
      findings: findings.length,
      createdAt: o.now,
    });
    for (const uid of await store.admins()) {
      if (!o.apply) o.log(`would tell admin ${uid}`);
      else if (await store.notify(uid, notification)) o.log(`told admin ${uid}`);
    }
  }
  return findings;
}

export async function runUsage(
  store: JobsStore,
  fetchMetric: (params: URLSearchParams) => Promise<unknown>,
  o: RunOptions,
): Promise<v2.UsageReading | null> {
  const values: Partial<Record<v2.UsageResource, number>> = {};
  const missing: string[] = [];
  for (const src of METRICS) {
    const figure = figureOf(await fetchMetric(monitoringQuery(src, o.now)));
    if (figure === null) missing.push(src.resource);
    else values[src.resource] = figure;
    o.log(`${src.resource}: ${figure === null ? "no data" : String(figure)}`);
  }
  o.log(`typed from the console: ${CONSOLE_ONLY.join(", ")}`);
  if (Object.keys(values).length === 0) {
    o.log("Cloud Monitoring returned nothing; no reading stored");
    return null;
  }
  const reading = usageReading(values, missing, o.now);
  if (o.apply) {
    await store.addUsageReading(reading);
    o.log(`stored reading ${reading.id}`);
  } else {
    o.log(`would store reading ${reading.id}`);
  }
  return reading;
}

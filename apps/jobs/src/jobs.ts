/**
 * The jobs over a {@link JobsStore} (specs 0105, 0106). Each one prints what it finds; only `apply`
 * writes (FR6). The lines end in the public log of a public repository: ids of stations and streams
 * only, never a name nor an account id.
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
    owners: await store.stationOwners(),
    lastMinute,
    now: o.now,
    ...(o.thresholdMs === undefined ? {} : { thresholdMs: o.thresholdMs }),
  });
  let sent = 0;
  for (const d of deliveries) {
    const n = d.notification as Extract<v2.Notification, { kind: "silence" }>;
    const since = new Date(n.since).toISOString();
    if (!o.apply) {
      o.log(`would tell the owner: stream ${n.streamId} silent since ${since}`);
    } else if (await store.notify(d.uid, n)) {
      sent += 1;
      o.log(`told the owner: stream ${n.streamId} silent since ${since}`);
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
      if (!o.apply) o.log("would tell an admin");
      else if (await store.notify(uid, notification)) o.log("told an admin");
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

/** Who may read each station's data, compared with Firestore, which decides (spec 0106). */
export async function runAccess(store: JobsStore, o: RunOptions): Promise<number> {
  const wrong = await store.repairAccess(o.apply);
  for (const line of wrong) o.log(`${o.apply ? "corrected" : "differs"} ${line}`);
  o.log(`${String(wrong.length)} station(s) whose access differed from Firestore`);
  // An id somebody else already holds stops its real owner from creating it.
  const orphans = await store.orphanAccess(o.apply);
  for (const path of orphans) o.log(`${o.apply ? "removed" : "without a document:"} ${path}`);
  o.log(`${String(orphans.length)} entr(ies) of stations or streams that do not exist`);
  // Never corrected here: who is an administrator is decided by a person, in the console.
  const admins = await store.adminMismatch();
  if (admins > 0)
    o.log(
      `ATTENTION: ${String(admins)} account(s) administrator in one database only: compare admins/ in both`,
    );
  return wrong.length + orphans.length + admins;
}

/** Removes the stations whose restore window ended, and the recordings in the trash (specs 0106, 0108). */
export async function runPurge(store: JobsStore, o: RunOptions): Promise<number> {
  const cutoff = o.now - v2.RESTORE_WINDOW_MS;
  const due = await store.deletedStations(cutoff);
  let purged = 0;
  for (const s of due) {
    const line = `station ${s.id}, deleted ${new Date(s.deletedAt).toISOString()}`;
    if (!o.apply) o.log(`would remove ${line}`);
    else if (await store.purgeStation(s.id, cutoff)) {
      purged += 1;
      o.log(`removed ${line}`);
    }
  }
  o.log(`${String(due.length)} station(s) past the restore window; ${String(purged)} removed`);
  const trash = await store.trashedPieces(cutoff);
  if (o.apply) for (const p of trash) await store.purgePiece(p.path);
  const mb = trash.reduce((sum, p) => sum + p.bytes, 0) / 1e6;
  o.log(
    `${String(trash.length)} piece(s) of recordings past the restore window (${mb.toFixed(1)} MB)${o.apply ? " removed" : ""}`,
  );
  // After removing: the counters are recounted from what is really stored (spec 0108 FR9).
  for (const line of await store.recountStorage(o.apply))
    o.log(`${o.apply ? "corrected" : "counter off"} ${line}`);
  return purged;
}

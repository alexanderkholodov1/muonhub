/**
 * Everything of an account in one JSON file (spec 0094 FR4). Built from parts, one page of minutes
 * at a time, so the whole of it is never held as one text.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";

const SESSION_LIMIT = 500;

type Provider = Pick<
  dp.DataProviderV2,
  | "getUser"
  | "listMyStations"
  | "listDevices"
  | "listStreams"
  | "listSessions"
  | "getSession"
  | "readMinutes"
>;

export async function exportAccount(
  provider: Provider,
  uid: string,
  onProgress: (minutes: number) => void,
  now = Date.now(),
): Promise<Blob> {
  const parts: string[] = [];
  const stations = await provider.listMyStations();
  parts.push(
    `{"format":"muonhub-account-export","version":1,"exportedAt":${String(now)},`,
    `"notes":"Raw counts, uncorrected. Minutes that were not recorded are absent, never zero.",`,
    `"user":${JSON.stringify(await provider.getUser(uid))},"stations":[`,
  );
  let minutes = 0;
  let skipped = stations.quarantine.count;
  for (const [i, station] of stations.items.entries()) {
    const [devices, streams] = await Promise.all([
      provider.listDevices(station.id),
      provider.listStreams(station.id),
    ]);
    skipped += devices.quarantine.count + streams.quarantine.count;
    parts.push(
      `${i === 0 ? "" : ","}{"station":${JSON.stringify(station)},"devices":${JSON.stringify(devices.items)},"streams":[`,
    );
    for (const [j, stream] of streams.items.entries()) {
      const sessions = await provider.listSessions(stream.id, { limit: SESSION_LIMIT });
      skipped += sessions.quarantine.count;
      parts.push(`${j === 0 ? "" : ","}{"stream":${JSON.stringify(stream)},"minutes":[`);
      const sessionIds = new Set<string>();
      let cursor: string | null = null;
      let first = true;
      do {
        const page: dp.Page<v2.MinuteRecord> = await provider.readMinutes(stream.id, {
          fromTs: 0,
          toTs: now,
          limit: 1440,
          cursor,
        });
        for (const m of page.items) {
          sessionIds.add(m.sessionId);
          parts.push(`${first ? "" : ","}${JSON.stringify(m)}`);
          first = false;
        }
        minutes += page.items.length;
        skipped += page.quarantine.count;
        onProgress(minutes);
        cursor = page.nextCursor;
      } while (cursor !== null);
      // The list stops at the newest 500; an older session is read by the id its minutes carry.
      const known = new Map(sessions.items.map((x) => [x.id, x]));
      if (sessions.items.length + sessions.quarantine.count >= SESSION_LIMIT) {
        for (const id of sessionIds) {
          if (known.has(id)) continue;
          const older = await provider.getSession(stream.id, id);
          if (older !== null) known.set(id, older);
        }
      }
      parts.push(`],"sessions":${JSON.stringify([...known.values()])}}`);
    }
    parts.push("]}");
  }
  // Records that do not match their format are counted, never hidden.
  parts.push(`],"minuteCount":${String(minutes)},"invalidRecordsSkipped":${String(skipped)}}`);
  return new Blob(parts, { type: "application/json" });
}

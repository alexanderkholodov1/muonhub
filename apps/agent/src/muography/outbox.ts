/**
 * Local outbox of muography hour documents (spec 0096 FR15). Each document is kept until the cloud
 * confirms it; a document the cloud already has (`already-exists`, write-once rules) counts as
 * delivered. Stored in its own SQLite file (`muography.db`) beside the agent's store, so the raw
 * layer and the minute outbox are untouched.
 */
import type { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";

export interface MuographyOutbox {
  enqueue(hour: v2.MuographyHour): void;
  pending(limit: number): v2.MuographyHour[];
  markSent(id: string): void;
  pendingCount(): number;
  close(): void;
}

export function memoryOutbox(): MuographyOutbox {
  const rows = new Map<string, v2.MuographyHour>();
  return {
    enqueue: (h) => {
      const id = v2.muographyHourId(h);
      if (!rows.has(id)) rows.set(id, h);
    },
    pending: (limit) => [...rows.values()].slice(0, limit),
    markSent: (id) => void rows.delete(id),
    pendingCount: () => rows.size,
    close: () => undefined,
  };
}

interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...args: unknown[]): unknown;
    all(...args: unknown[]): unknown[];
    get(...args: unknown[]): unknown;
  };
  close(): void;
}

export async function sqliteOutbox(path: string): Promise<MuographyOutbox> {
  const mod = (await import("node:sqlite")) as unknown as {
    DatabaseSync: new (p: string) => SqliteDb;
  };
  const db = new mod.DatabaseSync(path);
  db.exec(
    "CREATE TABLE IF NOT EXISTS muography_hours (id TEXT PRIMARY KEY, doc TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0)",
  );
  const ins = db.prepare("INSERT OR IGNORE INTO muography_hours (id, doc) VALUES (?, ?)");
  const sel = db.prepare("SELECT doc FROM muography_hours WHERE sent = 0 ORDER BY id LIMIT ?");
  const upd = db.prepare("UPDATE muography_hours SET sent = 1 WHERE id = ?");
  const cnt = db.prepare("SELECT COUNT(*) AS n FROM muography_hours WHERE sent = 0");
  return {
    enqueue: (h) => void ins.run(v2.muographyHourId(h), JSON.stringify(h)),
    pending: (limit) =>
      sel
        .all(limit)
        .map((r) => v2.MuographyHourSchema.parse(JSON.parse((r as { doc: string }).doc))),
    markSent: (id) => void upd.run(id),
    pendingCount: () => (cnt.get() as { n: number }).n,
    close: () => db.close(),
  };
}

/** Upload pending documents; returns how many were confirmed. Errors leave them pending. */
export async function flushMuography(
  outbox: MuographyOutbox,
  provider: Pick<dp.DataProviderV2, "putMuographyHour">,
  onError: (error: unknown) => void,
): Promise<number> {
  let sent = 0;
  for (const h of outbox.pending(50)) {
    try {
      await provider.putMuographyHour(h);
    } catch (error) {
      if ((error as { code?: string }).code !== "already-exists") {
        onError(error);
        break;
      }
    }
    outbox.markSent(v2.muographyHourId(h));
    sent++;
  }
  return sent;
}

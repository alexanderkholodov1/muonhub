/**
 * Short anonymous reads of the Realtime Database over HTTP (spec 0107 FR3). The SDK would hold one of
 * the free tier's 100 simultaneous connections per visitor; a request holds none.
 */
import { DataProviderError } from "./errors.js";
import type { MinuteRangePlan } from "./pagination.js";

const TIMEOUT_MS = 15_000;

export interface RtdbBase {
  origin: string;
  /** Only the emulator needs the namespace in the address. */
  ns?: string;
}

export function rtdbBase(config: {
  databaseURL: string;
  emulators?: { database?: { host: string; port: number } | undefined } | undefined;
}): RtdbBase {
  const url = new URL(config.databaseURL);
  if (config.emulators?.database === undefined) return { origin: url.origin };
  const { host, port } = config.emulators.database;
  return { origin: `http://${host}:${String(port)}`, ns: url.hostname.split(".")[0] ?? "" };
}

/** Entries of `path` in the planned key range, sorted by key. */
export async function restRange(
  base: RtdbBase,
  path: string,
  plan: MinuteRangePlan,
  fetcher: typeof fetch = fetch,
): Promise<[string, unknown][]> {
  const url = new URL(`/${path}.json`, base.origin);
  if (base.ns !== undefined) url.searchParams.set("ns", base.ns);
  url.searchParams.set("orderBy", '"$key"');
  // Keys are 13-digit times, so an exclusive bound is the neighbouring key.
  const next = (key: string, by: number): string => String(Number(key) + by).padStart(13, "0");
  url.searchParams.set(
    "startAt",
    `"${plan.startExclusive ? next(plan.startKey, 1) : plan.startKey}"`,
  );
  url.searchParams.set("endAt", `"${next(plan.endKey, -1)}"`);
  url.searchParams.set("limitToFirst", String(plan.fetchLimit));
  let res: Response;
  try {
    res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (cause) {
    throw new DataProviderError("unavailable", { cause });
  }
  if (res.status === 401 || res.status === 403) throw new DataProviderError("permission-denied");
  if (!res.ok) throw new DataProviderError("unavailable");
  const body: unknown = await res.json();
  if (body === null) return [];
  if (typeof body !== "object") throw new DataProviderError("invalid-data");
  return Object.entries(body).sort(([a], [b]) => (a < b ? -1 : 1));
}

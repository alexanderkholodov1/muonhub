/**
 * Browser fetch of the CORS-open sources (spec 0100 FR3). The response is size-limited and goes
 * through the same parser as a downloaded file. NASA's `DEMO_KEY` is a public, rate-limited key.
 */
import { parseDonkiGst, parseSwpcKp } from "./parse.js";
import { ExternalDataError, type ExternalEvent, type ExternalSeries } from "./types.js";

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const MAX_BYTES = 5_000_000;

async function getJson(url: string, fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new ExternalDataError("http", `HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new ExternalDataError("too-large", "response too large");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ExternalDataError("unexpected-shape", "not JSON");
  }
}

export const SWPC_KP_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json";

/** The last seven days of the planetary K index. */
export async function fetchSwpcKp(fetchImpl: FetchLike): Promise<ExternalSeries> {
  return parseSwpcKp(await getJson(SWPC_KP_URL, fetchImpl));
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function donkiGstUrl(fromTs: number, toTs: number, apiKey = "DEMO_KEY"): string {
  const key = encodeURIComponent(apiKey);
  return `https://api.nasa.gov/DONKI/GST?startDate=${day(fromTs)}&endDate=${day(toTs)}&api_key=${key}`;
}

/** Geomagnetic storms that started in [fromTs, toTs]. */
export async function fetchDonkiGst(
  fromTs: number,
  toTs: number,
  fetchImpl: FetchLike,
  apiKey?: string,
): Promise<ExternalEvent[]> {
  return parseDonkiGst(await getJson(donkiGstUrl(fromTs, toTs, apiKey), fetchImpl));
}

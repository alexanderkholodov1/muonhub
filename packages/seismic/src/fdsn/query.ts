/**
 * FDSN web service query builders (spec 0097 FR9; B-SE-06): `fdsnws-dataselect` (miniSEED) and
 * `fdsnws-station` (StationXML), per the FDSN Web Service Specifications 1.2. Public data beside
 * the station's own sensor; tests never call the network.
 *
 * Licences: FDSN data centres distribute open data under the terms of each network; most ask for
 * the network's DOI to be cited (see https://www.fdsn.org/networks/). `FDSN_ATTRIBUTION` is shown
 * wherever FDSN data is displayed, with the network codes used.
 */

export const FDSN_NODES = {
  earthscope: "https://service.earthscope.org",
  geofon: "https://geofon.gfz.de",
  orfeus: "https://orfeus-eu.org",
} as const;

export type FdsnNode = keyof typeof FDSN_NODES;

export const FDSN_ATTRIBUTION =
  "Seismic data from FDSN web services. Cite each network by its DOI as listed at https://www.fdsn.org/networks/ and follow the data centre's terms.";

/** Longest window one dataselect request may cover (keeps requests small and polite). */
export const MAX_DATASELECT_MS = 24 * 3_600_000;

const CODE = /^[A-Za-z0-9?*]{1,8}$/;
const LOCATION = /^([A-Za-z0-9?*]{1,2}|--)$/;

function list(values: string | readonly string[], re: RegExp, what: string): string {
  const items = typeof values === "string" ? [values] : [...values];
  if (items.length === 0) throw new RangeError(`${what}: at least one code`);
  for (const v of items) if (!re.test(v)) throw new RangeError(`${what}: invalid code "${v}"`);
  return items.join(",");
}

function queryString(entries: readonly (readonly [string, string])[]): string {
  // Commas, colons and wildcards are kept literal, as the FDSN examples write them.
  return entries
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",").replace(/%3A/g, ":")}`)
    .join("&");
}

/** FDSN time: ISO 8601 UTC without the zone suffix (e.g. 2024-01-01T00:00:00.000). */
export function fdsnTime(ts: number): string {
  if (!Number.isFinite(ts)) throw new RangeError("invalid time");
  return new Date(ts).toISOString().replace("Z", "");
}

export interface DataselectQuery {
  readonly network: string | readonly string[];
  readonly station: string | readonly string[];
  /** "--" selects the empty location code. */
  readonly location: string | readonly string[];
  readonly channel: string | readonly string[];
  readonly startTs: number;
  readonly endTs: number;
}

export function buildDataselectUrl(node: FdsnNode | string, q: DataselectQuery): string {
  if (!(q.endTs > q.startTs)) throw new RangeError("the window must end after it starts");
  if (q.endTs - q.startTs > MAX_DATASELECT_MS) throw new RangeError("the window exceeds 24 h");
  const base = node in FDSN_NODES ? FDSN_NODES[node as FdsnNode] : node;
  if (!/^https:\/\//.test(base)) throw new RangeError("FDSN base URLs must use https");
  const p: [string, string][] = [
    ["net", list(q.network, CODE, "network")],
    ["sta", list(q.station, CODE, "station")],
    ["loc", list(q.location, LOCATION, "location")],
    ["cha", list(q.channel, CODE, "channel")],
    ["starttime", fdsnTime(q.startTs)],
    ["endtime", fdsnTime(q.endTs)],
    ["format", "miniseed"],
    ["nodata", "404"],
  ];
  return `${base}/fdsnws/dataselect/1/query?${queryString(p)}`;
}

export interface StationQuery {
  readonly network?: string | readonly string[];
  readonly station?: string | readonly string[];
  readonly location?: string | readonly string[];
  readonly channel?: string | readonly string[];
  readonly startTs?: number;
  readonly endTs?: number;
  readonly level: "network" | "station" | "channel" | "response";
  /** Radial search around a point (degrees). */
  readonly around?: {
    readonly latitude: number;
    readonly longitude: number;
    readonly maxRadiusDeg: number;
  };
}

export function buildStationUrl(node: FdsnNode | string, q: StationQuery): string {
  const base = node in FDSN_NODES ? FDSN_NODES[node as FdsnNode] : node;
  if (!/^https:\/\//.test(base)) throw new RangeError("FDSN base URLs must use https");
  const p: [string, string][] = [];
  const set = (k: string, v: string) => p.push([k, v]);
  if (q.network !== undefined) set("net", list(q.network, CODE, "network"));
  if (q.station !== undefined) set("sta", list(q.station, CODE, "station"));
  if (q.location !== undefined) set("loc", list(q.location, LOCATION, "location"));
  if (q.channel !== undefined) set("cha", list(q.channel, CODE, "channel"));
  if (q.startTs !== undefined) set("starttime", fdsnTime(q.startTs));
  if (q.endTs !== undefined) set("endtime", fdsnTime(q.endTs));
  if (q.around !== undefined) {
    const { latitude, longitude, maxRadiusDeg } = q.around;
    if (!(
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180 &&
      maxRadiusDeg > 0 &&
      maxRadiusDeg <= 180
    )) {
      throw new RangeError("invalid radial search");
    }
    set("latitude", String(latitude));
    set("longitude", String(longitude));
    set("maxradius", String(maxRadiusDeg));
  }
  set("level", q.level);
  set("format", "xml");
  set("nodata", "404");
  return `${base}/fdsnws/station/1/query?${queryString(p)}`;
}

/** Minimal fetch signature, injected so this package stays free of I/O. */
export type FetchLike = (url: string) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}>;

/**
 * Downloads a dataselect URL with an injected fetch; `null` for 204/404 (no data), an error for
 * any other failure (never an empty result standing in for a failure).
 */
export async function fetchMiniseedBytes(
  fetchFn: FetchLike,
  url: string,
): Promise<Uint8Array | null> {
  const res = await fetchFn(url);
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw new Error(`FDSN request failed with HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

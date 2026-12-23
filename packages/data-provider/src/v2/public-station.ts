/**
 * Pure builders of derived records: the public projection and the RTDB authorization mirror.
 * The projection must hold exactly what the owner approved (`publicPrecision`) and no personal data.
 */
import { v2 } from "@muonhub/shared";

/** Rounding step of `approximate` locations: 0.1 degree (about 11 km). */
export const APPROXIMATE_STEP_DEG = 0.1;

function floorTo(value: number, step: number): number {
  return Math.floor(value / step + 1e-9) * step;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export interface ProjectionStats {
  deviceCount: number;
  active: boolean;
  streams: v2.PublicStream[];
}

/** What visitors learn about a station's devices and streams: running streams first, newest first. */
export function projectionStats(
  devices: readonly v2.Device[],
  streams: readonly v2.Stream[],
): ProjectionStats {
  const types = new Map(devices.map((d) => [d.id, d.deviceType.id]));
  const rank = (s: v2.Stream): number => (s.status === "active" ? 0 : 1);
  return {
    deviceCount: devices.length,
    active: devices.some((d) => d.status === "active"),
    streams: [...streams]
      .sort((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt)
      .flatMap((s) => {
        const deviceType = types.get(s.deviceId);
        return deviceType === undefined
          ? []
          : [{ id: s.id, deviceType, history: s.origin === "import" }];
      })
      .slice(0, v2.PUBLIC_STREAMS_MAX),
  };
}

/** The route shows where the detector really was, so it follows the owner's precision. */
function publicExperiment(e: v2.Experiment, precision: v2.PublicPrecision): v2.Experiment {
  if (precision === "exact") return e;
  const shown = { ...e };
  delete shown.route;
  return shown;
}

/** The copy of a device in another place of the same owner (spec 0110). */
export function deviceCopy(device: v2.Device, to: v2.Station, nowMs: number): v2.Device {
  return {
    ...device,
    id: randomId(),
    stationId: to.id,
    ownerUid: to.ownerUid,
    status: "inactive",
    createdAt: nowMs,
  };
}

/** The same detector, already present in the other place. */
export const sameDevice =
  (a: v2.Device) =>
  (b: v2.Device): boolean =>
    a.label === b.label &&
    a.serial === b.serial &&
    a.deviceType.id === b.deviceType.id &&
    a.deviceType.version === b.deviceType.version;

export function buildPublicStation(
  station: v2.Station,
  stats: ProjectionStats,
  nowMs: number,
): v2.PublicStation {
  const { location, publicPrecision: precision } = station;
  const base = {
    schemaVersion: 2 as const,
    id: station.id,
    name: station.name,
    precision,
    deviceCount: stats.deviceCount,
    active: stats.active,
    streams: stats.streams,
    ...(station.experiment === undefined
      ? {}
      : { experiment: publicExperiment(station.experiment, precision) }),
    updatedAt: nowMs,
  };
  let projection: v2.PublicStation;
  switch (precision) {
    case "exact":
      projection = {
        ...base,
        point: { lat: location.lat, lon: location.lon },
        city: location.city,
        countryCode: location.countryCode,
      };
      break;
    case "approximate":
      projection = {
        ...base,
        point: {
          lat: round6(floorTo(location.lat, APPROXIMATE_STEP_DEG)),
          lon: round6(floorTo(location.lon, APPROXIMATE_STEP_DEG)),
        },
        city: location.city,
        countryCode: location.countryCode,
      };
      break;
    case "city":
      projection = { ...base, city: location.city, countryCode: location.countryCode };
      break;
    case "country":
      projection = { ...base, countryCode: location.countryCode };
      break;
    case "hidden":
      projection = base;
      break;
  }
  return v2.PublicStationSchema.parse(projection);
}

/** Whether every browser and Node.js can show times in this zone. */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The access mirror as stored says exactly what it should (absent lists are empty ones). */
export function sameAccess(
  actual: unknown,
  wanted: v2.StationAccess & { pendingOwner?: string | undefined },
): boolean {
  if (typeof actual !== "object" || actual === null) return false;
  const a = actual as Record<string, unknown>;
  const uids = (list: unknown): string =>
    Object.keys(list ?? {})
      .sort()
      .join();
  return (
    a["ownerUid"] === wanted.ownerUid &&
    a["public"] === wanted.public &&
    a["pendingOwner"] === wanted.pendingOwner &&
    uids(a["editors"]) === uids(wanted.editors) &&
    uids(a["viewers"]) === uids(wanted.viewers)
  );
}

/** True when a public projection must exist for this station. */
export function isPublic(station: Pick<v2.Station, "visibility">): boolean {
  return station.visibility === "public";
}

export function buildStationAccess(
  station: Pick<v2.Station, "ownerUid" | "visibility">,
  members: readonly Pick<v2.StationMember, "uid" | "role">[],
): v2.StationAccess {
  const editors: Record<string, true> = {};
  const viewers: Record<string, true> = {};
  for (const m of members) (m.role === "editor" ? editors : viewers)[m.uid] = true;
  const access: v2.StationAccess = {
    ownerUid: station.ownerUid,
    public: isPublic(station),
  };
  if (Object.keys(editors).length > 0) access.editors = editors;
  if (Object.keys(viewers).length > 0) access.viewers = viewers;
  return v2.StationAccessSchema.parse(access);
}

/**
 * Recursively removes `undefined` (Firestore and RTDB reject it); never turns it into 0. What is not a
 * plain object (the server's time, bytes) is left as it is.
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => stripUndefined(v)) as T;
  if (
    typeof value === "object" &&
    value !== null &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
  ) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 20;

/**
 * Random id from the 62-character alphabet, drawn from the platform CSPRNG with rejection
 * sampling (no modulo bias). 20 characters carry about 119 bits.
 */
export function randomId(length = ID_LENGTH): string {
  const limit = 256 - (256 % ID_ALPHABET.length);
  let out = "";
  while (out.length < length) {
    const bytes = new Uint8Array(length * 2);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && out.length < length) out += ID_ALPHABET[b % ID_ALPHABET.length];
    }
  }
  return out;
}

/** New transfer id: random, no station or user id inside. */
export function newTransferId(): string {
  return randomId();
}

/** New stream id: random, because stream ids appear in anonymously readable paths. */
export function newStreamId(): string {
  return randomId();
}

/** New station id: random and unguessable; it carries no owner uid (ADR-009). */
export function newStationId(): string {
  return randomId();
}

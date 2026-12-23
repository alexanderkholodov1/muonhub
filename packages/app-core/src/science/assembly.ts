import type { v2 as dp } from "@muonhub/data-provider";
import { assemblyExpectation, type Plate } from "@muonhub/physics";
import type { v2 } from "@muonhub/shared";
import { DAY_MS, MINUTE_MS, readMinutes } from "./data.js";

export interface AssemblyRow {
  deviceId: string;
  include: boolean;
  x: number;
  y: number;
  z: number;
  tiltDeg: number;
}

export function plateOf(
  device: v2.Device,
  r: Pick<AssemblyRow, "x" | "y" | "z" | "tiltDeg">,
): Plate {
  const side = Math.sqrt(device.geometry.activeAreaCm2);
  return { x: r.x, y: r.y, z: r.z, widthCm: side, lengthCm: side, tiltDeg: r.tiltDeg };
}

/** Adjacent pairs from top to bottom (by height). */
export function adjacentPairs<T extends { z: number }>(rows: readonly T[]): [T, T][] {
  const sorted = [...rows].sort((a, b) => b.z - a.z);
  const out: [T, T][] = [];
  for (let i = 0; i + 1 < sorted.length; i++) out.push([sorted[i] as T, sorted[i + 1] as T]);
  return out;
}

/** One row per device: where the stored assembly puts it, or apart and left out. */
export function assemblyRows(
  devices: readonly v2.Device[],
  assembly: v2.Assembly | null,
): AssemblyRow[] {
  return devices.map((d, i) => {
    const m = assembly?.members.find((x) => x.deviceId === d.id);
    return m === undefined
      ? { deviceId: d.id, include: false, x: 0, y: 0, z: -10 * i, tiltDeg: 0 }
      : { deviceId: d.id, include: true, ...m.position, tiltDeg: m.tiltDeg };
  });
}

/** The assembly as it is stored, with the included rows only. */
export function assemblyRecord(
  stationId: string,
  rows: readonly AssemblyRow[],
  now: number,
): v2.Assembly {
  return {
    schemaVersion: 2,
    stationId,
    members: rows
      .filter((r) => r.include)
      .map((r) => ({
        deviceId: r.deviceId,
        position: { x: r.x, y: r.y, z: r.z },
        tiltDeg: r.tiltDeg,
      })),
    updatedAt: now,
  };
}

/** Null while the plates overlap or cross, as they do while a position is being typed. */
export function expectationOf(
  ...args: Parameters<typeof assemblyExpectation>
): ReturnType<typeof assemblyExpectation> | null {
  try {
    return assemblyExpectation(...args);
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

/** Each device's rate alone over the last day: events per second of live time (nominal when not measured). */
export async function measureSingles(
  provider: dp.DataProviderV2,
  deviceIds: readonly string[],
  streams: readonly v2.Stream[],
  now: number,
): Promise<Record<string, number>> {
  const toTs = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  const out: Record<string, number> = {};
  for (const id of deviceIds) {
    const stream = streams.find((s) => s.deviceId === id);
    if (stream === undefined) continue;
    let n = 0;
    let live = 0;
    for (const m of await readMinutes(provider, stream.id, toTs - DAY_MS, toTs)) {
      n += m.n;
      live += (m.liveMs ?? MINUTE_MS) / 1000;
    }
    if (live > 0) out[id] = n / live;
  }
  return out;
}

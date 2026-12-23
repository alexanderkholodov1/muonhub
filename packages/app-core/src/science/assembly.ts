import type { Plate } from "@muonhub/physics";
import type { v2 } from "@muonhub/shared";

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

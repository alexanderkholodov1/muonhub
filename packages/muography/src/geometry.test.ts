import { describe, expect, it } from "vitest";
import {
  defaultChannelMap,
  directionFromAngles,
  geometryHash,
  leverArmCm,
  localFrame,
  localToWorld,
  plannedMuograph,
  stripAt,
  stripCentreCm,
  validateGeometry,
  worldToLocal,
  zenithAzimuth,
} from "./geometry.js";

describe("geometry (FR1)", () => {
  it("planned muograph: 20 channels, 2 stations, lever arm 50 cm, valid", () => {
    const g = plannedMuograph();
    expect(g.channelMap).toHaveLength(20);
    expect(leverArmCm(g)).toBe(50);
    expect(() => validateGeometry(g)).not.toThrow();
    expect(defaultChannelMap(2, 5, 5)[5]).toEqual({ station: 0, axis: "y", strip: 0 });
  });

  it("rejects invalid geometries", () => {
    const g = plannedMuograph();
    expect(() => validateGeometry({ ...g, stationZCm: [0] })).toThrow(/two stations/);
    expect(() => validateGeometry({ ...g, stationZCm: [10, 0] })).toThrow(/ascending/);
    expect(() => validateGeometry({ ...g, stripWidthCm: 6 })).toThrow(/stripWidth/);
    expect(() => validateGeometry({ ...g, nx: 0 })).toThrow(/nx/);
    expect(() => validateGeometry({ ...g, ny: 1.5 })).toThrow(/ny/);
    expect(() => validateGeometry({ ...g, pitchCm: 0 })).toThrow(/pitch/);
    expect(() => validateGeometry({ ...g, pointing: { zenithDeg: 200, azimuthDeg: 0 } })).toThrow(
      /zenith/,
    );
    expect(() =>
      validateGeometry({ ...g, channelMap: [{ station: 3, axis: "x", strip: 0 }] }),
    ).toThrow(/out of range/);
  });

  it("strip centres and lookup, including gaps and the edges", () => {
    expect(stripCentreCm(0, 5, 5)).toBe(-10);
    expect(stripCentreCm(4, 5, 5)).toBe(10);
    expect(stripAt(-12.4, 5, 5, 5)).toBe(0);
    expect(stripAt(12.6, 5, 5, 5)).toBe(-1);
    expect(stripAt(0, 5, 5, 4)).toBe(2);
    expect(stripAt(2.2, 5, 5, 4)).toBe(-1); // in the 1 cm gap
  });

  it("local frame is orthonormal and right-handed for several pointings", () => {
    for (const [z, a] of [
      [0, 0],
      [60, 90],
      [90, 0],
      [75, 213],
    ] as const) {
      const { u, v, w } = localFrame({ zenithDeg: z, azimuthDeg: a });
      const dot = (p: readonly number[], q: readonly number[]): number =>
        p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
      expect(dot(u, v)).toBeCloseTo(0, 12);
      expect(dot(u, w)).toBeCloseTo(0, 12);
      expect(dot(v, w)).toBeCloseTo(0, 12);
      const cross = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      expect(cross[0]).toBeCloseTo(w[0], 12);
      expect(cross[1]).toBeCloseTo(w[1], 12);
      expect(cross[2]).toBeCloseTo(w[2], 12);
    }
  });

  it("the axis maps to the pointing; local ↔ world round trip", () => {
    const p = { zenithDeg: 70, azimuthDeg: 120 };
    const za = zenithAzimuth(localToWorld(p, [0, 0, 1]));
    expect(za.zenithDeg).toBeCloseTo(70, 10);
    expect(za.azimuthDeg).toBeCloseTo(120, 10);
    const d = directionFromAngles(55, 300);
    const back = localToWorld(p, worldToLocal(p, d));
    expect(back[0]).toBeCloseTo(d[0], 12);
    expect(back[2]).toBeCloseTo(d[2], 12);
    // Horizontal pointing north: local +v is up.
    const up = localToWorld({ zenithDeg: 90, azimuthDeg: 0 }, [0, 1, 0]);
    expect(up[2]).toBeCloseTo(1, 12);
    expect(zenithAzimuth([-1, 0, 0]).azimuthDeg).toBeCloseTo(270, 10);
  });

  it("geometry hash is stable and sensitive", () => {
    const a = plannedMuograph();
    expect(geometryHash(a)).toBe(geometryHash(plannedMuograph()));
    expect(geometryHash(a)).not.toBe(geometryHash({ ...a, stationZCm: [0, 60] }));
    expect(geometryHash(a)).toMatch(/^[0-9a-f]{8}$/);
  });
});

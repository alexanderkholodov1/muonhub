import { describe, expect, it } from "vitest";
import { binQuadrature } from "./acceptance.js";
import {
  defaultChannelMap,
  geometryHash,
  plannedMuograph,
  validateGeometry,
  type TelescopeGeometry,
} from "./geometry.js";
import {
  combineHours,
  decodeChannelMap,
  encodeChannelMap,
  geometryOfHour,
  sharedHours,
  type MuographyHourLike,
} from "./hours.js";
import { minimumMomentum } from "./opacity.js";
import { chiSquareSurvival, clopperPearson, poissonInterval } from "./stats.js";

const gaps: TelescopeGeometry = {
  ...plannedMuograph({ zenithDeg: 60, azimuthDeg: 90 }),
  stripWidthCm: 4,
  stationZCm: [0, 12, 50],
  channelMap: defaultChannelMap(3, 5, 5),
};

function hour(
  at: number,
  over: Partial<MuographyHourLike> = {},
  g: TelescopeGeometry = plannedMuograph(),
  provenance: Partial<MuographyHourLike["provenance"]> = {},
): MuographyHourLike {
  return {
    sessionId: "s1",
    hourStart: at * 3_600_000,
    liveMs: 3_600_000,
    binning: { nx: g.nx, ny: g.ny },
    counts: new Array<number>(81).fill(1),
    quality: { planeHits: [1, 2, 3, 4], offsetTracks: 12, offsetCount: 6 },
    provenance: {
      reconstructionVersion: 1,
      geometryHash: geometryHash(g),
      geometryLabel: g.label,
      pitchCm: g.pitchCm,
      stripWidthCm: g.stripWidthCm,
      stationZCm: g.stationZCm,
      channelMap: encodeChannelMap(g.channelMap),
      pointing: g.pointing,
      windowUs: 1,
      maxClusterSize: 2,
      ambiguity: "reject",
      maxResidualStrips: 1,
      ...provenance,
    },
    ...over,
  };
}

describe("muography hours (spec 0096 FR16)", () => {
  it("an hour gives back the telescope that made it, or says that it cannot", () => {
    expect(geometryOfHour(hour(0, {}, gaps))).toEqual(gaps);
    expect(decodeChannelMap(["1y12"])).toEqual([{ station: 1, axis: "y", strip: 12 }]);
    expect(() => decodeChannelMap(["1z2"])).toThrow(/channel/);
    const tilted = hour(0, {}, plannedMuograph(), { pointing: { zenithDeg: 45, azimuthDeg: 0 } });
    expect(() => geometryOfHour(tilted)).toThrow(/hash/);
    expect(combineHours([tilted])).toEqual({ groups: [], unreadable: 1 });
  });

  it("adds only hours of one telescope, one reconstruction and one kind", () => {
    const { groups, unreadable } = combineHours([
      hour(0),
      hour(1),
      hour(1), // the same document twice
      hour(2, { synthetic: true }),
      hour(3, {}, plannedMuograph(), { windowUs: 100 }),
      hour(4, {}, plannedMuograph(), { reconstructionVersion: 9 }),
      hour(5, {}, plannedMuograph(), { maxClusterSize: 5 }),
      hour(6, {}, plannedMuograph(), { ambiguity: "bestChi2" }),
      hour(7, {}, plannedMuograph({ zenithDeg: 30, azimuthDeg: 0 })),
      hour(8, { counts: [1, 2] }),
    ]);
    expect(groups).toHaveLength(7);
    expect(unreadable).toBe(1);
    expect(groups[0]).toMatchObject({
      hours: 2,
      liveS: 7200,
      synthetic: false,
      accidentalTracks: 4,
      planeHits: [2, 4, 6, 8],
    });
    expect(groups[0]!.counts.every((c) => c === 2)).toBe(true);
    const unmeasured = { planeHits: [1, 2, 3, 4], offsetTracks: 0, offsetCount: 0 };
    expect(combineHours([hour(0), hour(1, { quality: unmeasured })]).groups[0]).toMatchObject({
      accidentalTracks: null,
      hours: 2,
    });
  });

  it("finds hours used as sky and as target", () => {
    expect(sharedHours([hour(0), hour(1)], [hour(1), hour(2)])).toBe(1);
    expect(sharedHours([hour(0)], [hour(0, { sessionId: "s2" })])).toBe(0);
  });
});

describe("refusals", () => {
  it("a geometry that cannot be right, and an acceptance that is not modelled", () => {
    const g = plannedMuograph();
    const bad = (over: Partial<TelescopeGeometry>) => () => validateGeometry({ ...g, ...over });
    expect(bad({ pointing: { zenithDeg: Number.NaN, azimuthDeg: 0 } })).toThrow(/finite/);
    expect(bad({ pointing: { zenithDeg: 10, azimuthDeg: 360 } })).toThrow(/azimuth/);
    expect(bad({ channelMap: [g.channelMap[0]!, g.channelMap[0]!] })).toThrow(/same strip/);
    expect(() => binQuadrature(gaps, { index: 0, di: 0, dj: 0 })).toThrow(/not modelled/);
  });

  it("numbers outside their domain; a tiny tail keeps its size", () => {
    expect(() => minimumMomentum(Number.NaN)).toThrow(RangeError);
    expect(() => minimumMomentum(-1)).toThrow(RangeError);
    expect(minimumMomentum(0)).toBe(0);
    expect(() => clopperPearson(5, 10, 68)).toThrow(/confidence/);
    expect(() => poissonInterval(5, 0)).toThrow(/confidence/);
    // χ² = 300 with 80 degrees of freedom: far below what 1 − P can hold.
    expect(chiSquareSurvival(300, 80)).toBeGreaterThan(1e-30);
    expect(chiSquareSurvival(300, 80)).toBeLessThan(1e-20);
  });
});

import { describe, expect, it } from "vitest";
import {
  ChannelEventSchema,
  DeviceTypeSchema,
  isMultichannelHitType,
  MUOGRAPH_ASSUMED,
  MUNRA,
  muographyHourId,
  MuographyHourSchema,
} from "./index.js";

const hour = {
  schemaVersion: 2,
  streamId: "abcdefghijklmnopqrst",
  sessionId: "s1",
  hourStart: Date.UTC(2026, 0, 1, 5),
  completeMinutes: 60,
  liveSource: "nominal",
  liveMs: 3_600_000,
  binning: { kind: "stripOffset", nx: 5, ny: 5 },
  counts: new Array<number>(81).fill(3),
  quality: {
    ambiguous: 1,
    wideCluster: 0,
    incomplete: 900,
    stationSingles: [1000, 990],
    planeHits: [1100, 1090, 1080, 1070],
    offsetTracks: 0,
    offsetCount: 6,
    malformedLines: 0,
    clockAnomalies: 0,
  },
  provenance: {
    reconstructionVersion: 1,
    geometryHash: "0a1b2c3d",
    geometryLabel: "usfq-muograph-assumed",
    pitchCm: 5,
    stripWidthCm: 4,
    stationZCm: [0, 50],
    channelMap: ["0x0", "0y0", "1x0", "1y15"],
    pointing: { zenithDeg: 60, azimuthDeg: 90 },
    windowUs: 1,
    maxClusterSize: 2,
    ambiguity: "reject",
    maxResidualStrips: 1,
    agentVersion: "v6.0.0-alpha",
    deviceTypeId: "muograph-assumed",
    deviceTypeVersion: 1,
  },
  synthetic: true,
  createdAt: Date.UTC(2026, 0, 1, 6),
};

describe("muography contracts (spec 0096)", () => {
  it("accepts a valid hour and builds its id", () => {
    expect(MuographyHourSchema.parse(hour).counts).toHaveLength(81);
    expect(muographyHourId(hour)).toBe(`${hour.hourStart}_s1`);
  });

  it("rejects a wrong bin count, an unaligned hour, too much live time, extra keys", () => {
    expect(() => MuographyHourSchema.parse({ ...hour, counts: [1, 2] })).toThrow();
    expect(() => MuographyHourSchema.parse({ ...hour, hourStart: hour.hourStart + 1 })).toThrow();
    expect(() => MuographyHourSchema.parse({ ...hour, completeMinutes: 30 })).toThrow();
    expect(() => MuographyHourSchema.parse({ ...hour, rawHits: [] })).toThrow();
    expect(() => MuographyHourSchema.parse({ ...hour, counts: new Array(81).fill(-1) })).toThrow();
  });

  it("ChannelEvent keeps compatibility and gains an optional device-clock µs field", () => {
    expect(ChannelEventSchema.parse({ channel: 3, t: 1, amplitude: 2 })).toEqual({
      channel: 3,
      t: 1,
      amplitude: 2,
    });
    expect(
      ChannelEventSchema.parse({ channel: 3, t: 1, amplitude: 2, deviceTimeUs: 4_294_967_296 + 5 })
        .deviceTimeUs,
    ).toBe(4_294_967_301);
    expect(() =>
      ChannelEventSchema.parse({ channel: 3, t: 1, amplitude: 2, deviceTimeUs: 1.5 }),
    ).toThrow();
  });

  it("the assumed muograph device type is valid, unverified and multichannel", () => {
    expect(DeviceTypeSchema.parse(MUOGRAPH_ASSUMED).timeSource.kind).toBe("deviceUs");
    expect(MUOGRAPH_ASSUMED.parser.fields.every((f) => f.unverified === true)).toBe(true);
    expect(isMultichannelHitType(MUOGRAPH_ASSUMED)).toBe(true);
    expect(isMultichannelHitType(MUNRA)).toBe(false);
  });
});

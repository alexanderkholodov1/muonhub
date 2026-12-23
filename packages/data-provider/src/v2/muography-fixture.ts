/**
 * Test fixture: a valid muography hour document (spec 0096). Used by unit and rules tests.
 */
import type { v2 } from "@muonhub/shared";

const DEFAULT_STREAM = "abcdefghijklmnopqrst";

export function muographyHour(
  hourStart: number,
  sessionId = "s1",
  streamId = DEFAULT_STREAM,
): v2.MuographyHour {
  return {
    schemaVersion: 2,
    streamId,
    sessionId,
    hourStart,
    completeMinutes: 60,
    liveSource: "nominal",
    liveMs: 3_600_000,
    binning: { kind: "stripOffset", nx: 5, ny: 5 },
    counts: new Array<number>(81).fill(2),
    quality: {
      ambiguous: 0,
      wideCluster: 0,
      incomplete: 10,
      stationSingles: [100, 100],
      planeHits: [110, 110, 110, 110],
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
      stripWidthCm: 5,
      stationZCm: [0, 50],
      channelMap: ["0", "1"].flatMap((s) =>
        ["x", "y"].flatMap((a) => [0, 1, 2, 3, 4].map((i) => `${s}${a}${i}`)),
      ),
      pointing: { zenithDeg: 60, azimuthDeg: 90 },
      windowUs: 1,
      maxClusterSize: 2,
      ambiguity: "reject",
      maxResidualStrips: 1,
      agentVersion: "test",
      deviceTypeId: "muograph-assumed",
      deviceTypeVersion: 1,
    },
    createdAt: hourStart + 3_600_000,
  };
}

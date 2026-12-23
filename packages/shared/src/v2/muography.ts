/**
 * Muography derived counts (spec 0096 FR15–FR16). Raw hits never leave the agent machine; what is
 * uploaded is one document per stream, session and UTC hour: reconstructed tracks per direction bin
 * (strip offsets between the rear and the front station), summed over the hour's COMPLETE minutes,
 * with live time, quality counters and the reconstruction provenance (ADR-006). A bin is always
 * present once the hour has exposure; 0 means "exposure and no track".
 */
import { z } from "zod";
import { EpochMsSchema, IdSchema, SchemaVersionSchema } from "./primitives.js";
import { LiveSourceSchema } from "./records.js";

export const HOUR_MS = 3_600_000;
const count = z.number().int().nonnegative();

export const MuographyBinningSchema = z.strictObject({
  kind: z.literal("stripOffset"),
  nx: z.number().int().min(1).max(16),
  ny: z.number().int().min(1).max(16),
});

export const MuographyProvenanceSchema = z.strictObject({
  reconstructionVersion: z.number().int().positive(),
  geometryHash: z.string().regex(/^[0-9a-f]{8}$/),
  geometryLabel: z.string().min(1).max(80),
  pitchCm: z.number().positive(),
  stripWidthCm: z.number().positive(),
  /** Station positions along the axis, rear first. */
  stationZCm: z.array(z.number()).min(2).max(8),
  /** Per device channel: station, axis, strip ("0x3"). With it the acceptance can be recomputed. */
  channelMap: z
    .array(z.string().regex(/^[0-7][xy](?:\d|1[0-5])$/))
    .min(4)
    .max(256),
  pointing: z.strictObject({
    zenithDeg: z.number().min(0).max(180),
    azimuthDeg: z.number().min(0).lt(360),
  }),
  windowUs: z.number().positive().max(1_000_000),
  maxClusterSize: z.number().int().positive().max(16),
  ambiguity: z.enum(["reject", "bestChi2"]),
  maxResidualStrips: z.number().nonnegative().max(16),
  agentVersion: z.string().min(1).max(64),
  deviceTypeId: IdSchema,
  deviceTypeVersion: z.number().int().positive(),
});

export const MuographyQualitySchema = z.strictObject({
  ambiguous: count,
  wideCluster: count,
  incomplete: count,
  /** Station-level X·Y singles per station. */
  stationSingles: z.array(count).min(2).max(8),
  /** Hits per (station, axis) plane: station 0 X, station 0 Y, station 1 X, … */
  planeHits: z.array(count).min(4).max(16),
  /** Accepted tracks with the front station shifted by `offsetCount` offsets ≫ window. */
  offsetTracks: count,
  offsetCount: z.number().int().min(0).max(16),
  malformedLines: count,
  clockAnomalies: count,
});

export const MuographyHourSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    streamId: IdSchema,
    sessionId: IdSchema,
    hourStart: EpochMsSchema.refine((v) => v % HOUR_MS === 0, "start of a UTC hour"),
    completeMinutes: z.number().int().min(1).max(60),
    liveSource: LiveSourceSchema,
    liveMs: z.number().gt(0).max(HOUR_MS),
    binning: MuographyBinningSchema,
    counts: z.array(count).min(1).max(961),
    quality: MuographyQualitySchema,
    provenance: MuographyProvenanceSchema,
    synthetic: z.boolean().optional(),
    createdAt: EpochMsSchema,
  })
  .superRefine((h, ctx) => {
    if (h.counts.length !== (2 * h.binning.nx - 1) * (2 * h.binning.ny - 1))
      ctx.addIssue({ code: "custom", message: "counts length must be (2nx−1)(2ny−1)" });
    if (h.liveMs > h.completeMinutes * 60_000)
      ctx.addIssue({ code: "custom", message: "liveMs cannot exceed the complete minutes" });
  });

/** Document id: `<hourStart>_<sessionId>` (one per stream, session and hour; create-only). */
export function muographyHourId(h: Pick<MuographyHour, "hourStart" | "sessionId">): string {
  return `${h.hourStart}_${h.sessionId}`;
}

export type MuographyHour = z.infer<typeof MuographyHourSchema>;
export type MuographyProvenance = z.infer<typeof MuographyProvenanceSchema>;
export type MuographyQuality = z.infer<typeof MuographyQualitySchema>;

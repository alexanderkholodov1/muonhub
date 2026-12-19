/**
 * Sampled streams (spec 0097 FR1, FR12): devices that deliver continuous samples (the seismic
 * sensor, ~100 samples/s) rather than events. Raw samples never leave the agent (ADR-005); the
 * cloud receives per-minute features of complete minutes and an event catalogue, each carrying
 * the recipe that produced it (ADR-006). Units are device counts: the sensor response is unknown.
 */
import { z } from "zod";
import { EpochMsSchema, MinuteTsSchema, SchemaVersionSchema } from "./primitives.js";

/** The `sampling` block of a sampled device type. */
export const SamplingSchema = z.strictObject({
  rateHz: z.number().positive().max(10_000),
  /** One entry per channel, in column order (e.g. Z, N, E). */
  components: z.array(z.string().min(1).max(16)).min(1).max(16),
  unit: z.literal("count"),
  /** True while the rate, components and unit are assumed, not read from real output. */
  unverified: z.boolean().optional(),
});

export const FeatureRecipeRefSchema = z.strictObject({
  id: z.literal("seismic-minute-features"),
  version: z.number().int().positive(),
});

const nonNegative = z.number().nonnegative();

export const ChannelFeaturesSchema = z
  .strictObject({
    channel: z.number().int().nonnegative().max(15),
    samples: z.number().int().positive(),
    mean: z.number(),
    rms: nonNegative,
    peak: nonNegative,
    min: z.number(),
    max: z.number(),
    /** Absent during warm-up (never 0). */
    bandRms: nonNegative.optional(),
    /** Absent during warm-up (never 0). */
    triggers: z.number().int().nonnegative().optional(),
    warmup: z.boolean(),
  })
  .superRefine((c, ctx) => {
    if (!(c.min <= c.mean && c.mean <= c.max)) {
      ctx.addIssue({ code: "custom", path: ["mean"], message: "min ≤ mean ≤ max" });
    }
    const banded = c.bandRms !== undefined && c.triggers !== undefined;
    const none = c.bandRms === undefined && c.triggers === undefined;
    if (c.warmup ? !none : !banded) {
      ctx.addIssue({
        code: "custom",
        path: ["warmup"],
        message: "bandRms and triggers are present exactly when the minute is out of warm-up",
      });
    }
  });

export const SampledMinuteRecordSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    ts: MinuteTsSchema,
    sessionId: z.string().min(1).max(128),
    recipe: FeatureRecipeRefSchema,
    rateHz: z.number().positive().max(10_000),
    unit: z.literal("count"),
    channels: z.array(ChannelFeaturesSchema).min(1).max(16),
  })
  .refine((r) => new Set(r.channels.map((c) => c.channel)).size === r.channels.length, {
    message: "channels are unique",
    path: ["channels"],
  });

export const SeismicEventSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    sessionId: z.string().min(1).max(128),
    recipe: FeatureRecipeRefSchema,
    channel: z.number().int().nonnegative().max(15),
    onsetTs: EpochMsSchema,
    endTs: EpochMsSchema,
    durationMs: nonNegative,
    /** max |band-passed signal| during the event (counts). */
    peak: nonNegative,
    maxRatio: z.number().positive(),
    truncated: z.boolean(),
  })
  .refine((e) => e.endTs >= e.onsetTs && Math.abs(e.endTs - e.onsetTs - e.durationMs) < 1, {
    message: "endTs = onsetTs + durationMs",
    path: ["durationMs"],
  });

/** RTDB key of a sampled minute (13-digit, as for event-stream minutes). */
export function sampledMinuteKey(ts: number): string {
  return String(ts).padStart(13, "0");
}

/** RTDB key of a catalogue event: onset (13 digits, ms, rounded down) + "c" + channel. */
export function seismicEventKey(e: { onsetTs: number; channel: number }): string {
  return `${String(Math.floor(e.onsetTs)).padStart(13, "0")}c${e.channel}`;
}

export type Sampling = z.infer<typeof SamplingSchema>;
export type FeatureRecipeRef = z.infer<typeof FeatureRecipeRefSchema>;
export type ChannelFeatures = z.infer<typeof ChannelFeaturesSchema>;
export type SampledMinuteRecord = z.infer<typeof SampledMinuteRecordSchema>;
export type SeismicEvent = z.infer<typeof SeismicEventSchema>;

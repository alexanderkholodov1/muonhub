/**
 * Device types — declarative definitions of a kind of hardware (spec 0083 FR4; Bring Your Own
 * Detector foundation). A device type says how its serial output is read and what each field means.
 */
import { z } from "zod";
import {
  AmplitudeUnitSchema,
  EpochMsSchema,
  IdSchema,
  SchemaVersionSchema,
  UidSchema,
} from "./primitives.js";
import { SamplingSchema } from "./sampled.js";

export const DeviceTypeStatusSchema = z.enum([
  "builtin",
  "draft",
  "community",
  "review",
  "verified",
]);

export const DeviceTypeLabelSchema = z.enum(["needsReview", "deprecated"]);

/** Canonical quantities a device field can map to. */
export const CanonicalQuantitySchema = z.enum([
  "eventId",
  "deviceTime",
  "adc",
  "amplitude",
  "temperature",
  "pressure",
  "deadTime",
  "coincidenceFlag",
  /** Channel number of a multichannel hit (one line per hit, e.g. a muograph). */
  "channel",
  /** One sample of a sampled stream (spec 0097); the field's `channel` says which. */
  "sample",
  "ignored",
]);

export const QuantityUnitSchema = z.enum([
  "count",
  "ms",
  "s",
  "us",
  "mV",
  "V",
  "adc",
  "degC",
  "Pa",
  "hPa",
  "percent",
  "flag",
  "none",
]);

export const FieldMappingSchema = z.strictObject({
  /** Column index (columns parser) or key (json / keyValue parser). */
  source: z.union([z.number().int().nonnegative(), z.string().min(1).max(64)]),
  quantity: CanonicalQuantitySchema,
  unit: QuantityUnitSchema,
  channel: z.number().int().nonnegative().optional(),
  /** True when the meaning or unit has not been verified against real hardware output. */
  unverified: z.boolean().optional(),
  note: z.string().max(500).optional(),
});

/**
 * A header pattern runs on every line of a device, on other people's machines. Only patterns whose
 * cost cannot explode are taken: anchored at the start, no repeated group, no back reference or
 * lookaround, and at most one unbounded repetition.
 */
function safeHeaderPattern(source: string): boolean {
  const s = source.replace(/\\[^1-9k]/g, "_").replace(/\[\^?[^\]]*\]/g, "_");
  if (!s.startsWith("^") || /\\|\)[*+?{]|\(\?[^:]/.test(s)) return false;
  if ((s.match(/[*+]|\{\d+,\}/g) ?? []).length > 1) return false;
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

export const DeviceTypeSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  version: z.number().int().positive(),
  name: z.string().min(1).max(120),
  status: DeviceTypeStatusSchema,
  authorUid: UidSchema.optional(),
  channels: z.number().int().positive().max(256),
  transport: z.strictObject({
    baud: z.number().int().positive(),
    lineTerminator: z.enum(["LF", "CRLF", "CR"]),
    encoding: z.enum(["ascii", "utf8"]),
  }),
  parser: z.strictObject({
    kind: z.enum(["columns", "json", "keyValue"]),
    /** Column separator for the `columns` parser. */
    separator: z.enum(["whitespace", "tab", "comma", "semicolon"]).optional(),
    /** Regular expression (source) identifying header/comment lines to skip. */
    headerPattern: z
      .string()
      .max(200)
      .refine(safeHeaderPattern, "not a header pattern that can be run safely")
      .optional(),
    /** Marker that ends a record and splits concatenated records (e.g. "COSMIC"). */
    recordMarker: z.string().max(32).optional(),
    fields: z.array(FieldMappingSchema).min(1).max(256),
  }),
  timeSource: z.strictObject({
    kind: z.enum(["host", "deviceMs", "deviceS", "deviceUs"]),
    /** Counter width in bits for rollover (e.g. 32 for Arduino millis()). */
    rolloverBits: z.number().int().positive().max(64).optional(),
  }),
  counterSemantics: z.enum(["linePerEvent", "eventId", "cumulativeCount"]),
  deadTimeSemantics: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("cumulative"),
      unit: z.enum(["us", "ms", "s"]),
      unverified: z.boolean().optional(),
    }),
    z.strictObject({ kind: z.literal("perEvent"), unit: z.enum(["us", "ms", "s"]) }),
    z.strictObject({ kind: z.literal("percent") }),
    z.strictObject({ kind: z.literal("none") }),
  ]),
  defaults: z.strictObject({
    saturation: z
      .strictObject({ value: z.number().positive(), unit: AmplitudeUnitSchema })
      .optional(),
    /** Declared dead time per event, used only when no counter exists (spec 0085). */
    tauUs: z.number().positive().optional(),
    geometry: z
      .strictObject({
        activeAreaCm2: z.number().positive(),
        thicknessCm: z.number().positive(),
        material: z.string().min(1).max(80),
      })
      .optional(),
    /** Fixed amplitude histogram bin edges for day summaries (ascending, device units). */
    histogramEdges: z.array(z.number()).min(2).max(1025).optional(),
  }),
  /** Present only for sampled device types (spec 0097): lines are frames of samples, not events. */
  sampling: SamplingSchema.optional(),
  /** Catalogue labels, set by admins only (spec 0098 FR6). */
  labels: z.array(DeviceTypeLabelSchema).max(2).optional(),
  /** The type this one was copied from (spec 0098 FR8). */
  forkedFrom: z.strictObject({ id: IdSchema, version: z.number().int().positive() }).optional(),
  createdAt: EpochMsSchema,
});

/**
 * `deviceTypes/{typeId}/feedback/{id}` — a comment or a report on a device type (spec 0098 FR7).
 * The text is never edited; only `resolved` changes, by the type's author or an admin.
 */
export const DeviceTypeFeedbackSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  typeId: IdSchema,
  authorUid: UidSchema,
  kind: z.enum(["comment", "report"]),
  body: z.string().trim().min(1).max(2000),
  resolved: z.boolean(),
  createdAt: EpochMsSchema,
});

export type DeviceTypeStatus = z.infer<typeof DeviceTypeStatusSchema>;
export type CanonicalQuantity = z.infer<typeof CanonicalQuantitySchema>;
export type FieldMapping = z.infer<typeof FieldMappingSchema>;
export type DeviceType = z.infer<typeof DeviceTypeSchema>;
export type DeviceTypeLabel = z.infer<typeof DeviceTypeLabelSchema>;
export type DeviceTypeFeedback = z.infer<typeof DeviceTypeFeedbackSchema>;

/**
 * Recipes, views and labelled derived series (spec 0095 FR11–FR13; ADR-004, ADR-006).
 *
 * - A **recipe** is a reusable, declarative processing sequence, versioned and append-only, scoped
 *   to a station: `stations/{stationId}/recipes/{recipeId}_v{version}`.
 * - A **view** is a recipe version applied to a stream, with the steps embedded so it is
 *   reproducible on its own: `streams/{streamId}/views/{viewId}_v{version}`. The **raw view**
 *   always exists, is never stored and has no steps.
 * - A **derived series** exists only after an explicit, labelled request and carries its
 *   provenance: `streams/{streamId}/derived/{id}`. It never replaces raw data.
 */
import { z } from "zod";
import {
  AmplitudeUnitSchema,
  EpochMsSchema,
  IdSchema,
  SchemaVersionSchema,
  StationIdSchema,
  UidSchema,
} from "./primitives.js";
import { StreamIdSchema } from "./stream.js";

export const RecipeStepSchema = z.discriminatedUnion("kind", [
  /** Which calibration applies: the one valid at each minute (highest validFrom ≤ t) or a fixed version. */
  z.strictObject({
    kind: z.literal("calibration"),
    mode: z.enum(["valid-at-time", "fixed"]),
    version: z.number().int().positive().optional(),
  }),
  /**
   * Keep events at or above a threshold. Needs event-level data or hourly histograms; on per-minute
   * records it is reported as not applicable, never approximated.
   */
  z.strictObject({
    kind: z.literal("amplitudeThreshold"),
    source: z.enum(["value", "calibration"]),
    value: z.number().nonnegative().optional(),
    unit: AmplitudeUnitSchema.optional(),
  }),
  /** Live-time (dead-time) correction on or off. */
  z.strictObject({ kind: z.literal("deadTime"), enabled: z.boolean() }),
  /** Barometric correction; β (%/hPa) and P₀ (hPa) from the calibration or fixed here. */
  z.strictObject({
    kind: z.literal("pressure"),
    enabled: z.boolean(),
    source: z.enum(["calibration", "fixed"]),
    betaPercentPerHpa: z.number().min(-2).max(2).optional(),
    p0Hpa: z.number().gt(0).max(1100).optional(),
  }),
  /** Restrict to a time window [fromTs, toTs). */
  z.strictObject({
    kind: z.literal("timeWindow"),
    fromTs: EpochMsSchema.optional(),
    toTs: EpochMsSchema.optional(),
  }),
  /** Aggregate to bins of this many minutes. */
  z.strictObject({ kind: z.literal("bin"), minutes: z.number().int().min(1).max(1440) }),
]);

/** Each kind of step at most once: a recipe is applied by kind, so a repeated one would be ignored. */
export const RecipeStepsSchema = z
  .array(RecipeStepSchema)
  .max(16)
  .refine((steps) => new Set(steps.map((s) => s.kind)).size === steps.length, {
    message: "a step appears twice",
  });

const NameSchema = z.string().min(1).max(120);

export const RecipeSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  version: z.number().int().positive(),
  stationId: StationIdSchema,
  name: NameSchema,
  description: z.string().max(1000).optional(),
  steps: RecipeStepsSchema,
  authorUid: UidSchema,
  createdAt: EpochMsSchema,
});

export const ViewSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  version: z.number().int().positive(),
  streamId: StreamIdSchema,
  name: NameSchema,
  recipe: z.strictObject({ id: IdSchema, version: z.number().int().positive() }),
  /** Snapshot of the recipe's steps at that version. */
  steps: RecipeStepsSchema,
  authorUid: UidSchema,
  createdAt: EpochMsSchema,
});

/** The built-in raw view: always present, never stored, no steps (ADR-006). */
export const RAW_VIEW_ID = "raw";

export const MAX_DERIVED_POINTS = 10_080;

const StepKindSchema = z.enum([
  "calibration",
  "amplitudeThreshold",
  "deadTime",
  "pressure",
  "timeWindow",
  "bin",
]);

export const DerivedSeriesSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    id: IdSchema,
    streamId: StreamIdSchema,
    /** Always true: this series is derived, never raw. */
    derived: z.literal(true),
    label: NameSchema,
    requestedBy: UidSchema,
    producedBy: z.enum(["web", "agent"]),
    source: z.strictObject({
      viewId: IdSchema,
      viewVersion: z.number().int().positive().optional(),
      steps: RecipeStepsSchema,
      fromTs: EpochMsSchema,
      toTs: EpochMsSchema,
      physicsVersion: z.string().min(1).max(40),
      build: z.string().max(80).optional(),
    }),
    quantity: z.enum(["rate", "uncorrectedRate", "flux"]),
    unit: z.string().min(1).max(24),
    binMs: z.number().int().min(60_000).max(86_400_000),
    /** Bin starts; absent bins are simply absent (never zero). */
    ts: z.array(EpochMsSchema).max(MAX_DERIVED_POINTS),
    value: z.array(z.number()).max(MAX_DERIVED_POINTS),
    sigma: z.array(z.number().nonnegative()).max(MAX_DERIVED_POINTS),
    /** Per point: true when part of it has no measured live time (no dead-time correction). */
    uncorrected: z.array(z.boolean()).max(MAX_DERIVED_POINTS),
    /** What the recipe really did (ADR-006): a requested step may not have been applicable. */
    applied: z.array(StepKindSchema).max(16),
    notApplied: z
      .array(z.strictObject({ step: StepKindSchema, reason: z.string().min(1).max(40) }))
      .max(16),
    /** Source cells left out because a step needed something they lack. */
    excludedCells: z.number().int().nonnegative(),
    /** Amplitude threshold after snapping to a histogram edge. */
    effectiveThreshold: z.number().optional(),
    createdAt: EpochMsSchema,
  })
  .superRefine((d, ctx) => {
    if (
      d.value.length !== d.ts.length ||
      d.sigma.length !== d.ts.length ||
      d.uncorrected.length !== d.ts.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "ts, value, sigma and uncorrected align",
      });
    }
    if (!(d.source.toTs > d.source.fromTs)) {
      ctx.addIssue({ code: "custom", path: ["source", "toTs"], message: "toTs after fromTs" });
    }
  });

/** Longest canonical text of a seismic plan; today's templates take about 1.5 kB. */
export const MAX_PLAN_TEXT = 8000;

/**
 * The plan of a seismic analysis as it is asked to be stored (spec 0115): the canonical text of its
 * protocol, whose SHA-256 is the id. Append-only at `streams/{streamId}/plans/{id}`.
 */
export const NewSeismicPlanSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: z.string().regex(/^[0-9a-f]{64}$/),
  /** The particle stream. */
  streamId: StreamIdSchema,
  seismicStreamId: StreamIdSchema,
  protocol: z.string().min(2).max(MAX_PLAN_TEXT),
  authorUid: UidSchema,
});

/** A stored plan. `registeredAt` is written by the server; nobody chooses it. */
export const SeismicPlanSchema = NewSeismicPlanSchema.extend({ registeredAt: EpochMsSchema });

/** Document id of a versioned recipe or view. */
export function versionedDocId(id: string, version: number): string {
  return `${id}_v${version}`;
}

export type RecipeStep = z.infer<typeof RecipeStepSchema>;
export type Recipe = z.infer<typeof RecipeSchema>;
export type View = z.infer<typeof ViewSchema>;
export type DerivedSeries = z.infer<typeof DerivedSeriesSchema>;
export type NewSeismicPlan = z.infer<typeof NewSeismicPlanSchema>;
export type SeismicPlan = z.infer<typeof SeismicPlanSchema>;

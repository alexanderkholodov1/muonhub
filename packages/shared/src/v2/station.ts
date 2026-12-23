/**
 * Stations, sharing, ownership transfers, and the public projection (spec 0083 FR2, FR3, FR15).
 */
import { z } from "zod";
import {
  CountryCodeSchema,
  EpochMsSchema,
  IdSchema,
  RandomIdSchema,
  SchemaVersionSchema,
  StationIdSchema,
  UidSchema,
} from "./primitives.js";

export const VisibilitySchema = z.enum(["public", "institution", "private"]);
export const PublicPrecisionSchema = z.enum(["exact", "approximate", "city", "country", "hidden"]);
export type PublicPrecision = z.infer<typeof PublicPrecisionSchema>;

/** Exact location: private (owner and members only). */
export const StationLocationSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  altitudeM: z.number().min(-500).max(9000),
  city: z.string().min(1).max(120),
  countryCode: CountryCodeSchema,
});

/** Reserved owner of stations nobody owns; admins act as their owner (spec 0106 FR3). */
export const CUSTODY_UID = "muonhubCustody";
/** How long a deleted station can be restored (spec 0106 FR5). */
export const RESTORE_WINDOW_MS = 30 * 86_400_000;

/** At most this many points describe the route of an experiment. */
export const ROUTE_MAX_POINTS = 100;

/**
 * Present when the place is an experiment (spec 0110): the detector moved, or something changed on
 * purpose. Its name is the title; `location` is where it started.
 */
export const ExperimentSchema = z
  .strictObject({
    description: z.string().min(1).max(4000),
    startedAt: EpochMsSchema.optional(),
    endedAt: EpochMsSchema.optional(),
    /** In order. Published only when the place is published exactly. */
    route: z
      .array(
        z.strictObject({
          lat: z.number().min(-90).max(90),
          lon: z.number().min(-180).max(180),
          altitudeM: z.number().min(-500).max(20_000),
        }),
      )
      .min(2)
      .max(ROUTE_MAX_POINTS)
      .optional(),
  })
  .refine((e) => e.startedAt === undefined || e.endedAt === undefined || e.endedAt >= e.startedAt, {
    message: "an experiment cannot end before it starts",
    path: ["endedAt"],
  });
export type Experiment = z.infer<typeof ExperimentSchema>;

export const StationSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: StationIdSchema,
  ownerUid: UidSchema,
  name: z.string().min(1).max(120),
  location: StationLocationSchema,
  publicPrecision: PublicPrecisionSchema,
  /** Required, no default (D22). */
  visibility: VisibilitySchema,
  institutionId: IdSchema.optional(),
  /** IANA time zone, e.g. "America/Guayaquil". */
  timezone: z.string().min(1).max(64),
  /** Set at creation, or never (spec 0110). */
  experiment: ExperimentSchema.optional(),
  /** Id of the last ownership transfer, when the station has changed owner. */
  transferId: RandomIdSchema.optional(),
  /** Set while the station is deleted and can still be restored (spec 0106 FR5). */
  deletedAt: EpochMsSchema.optional(),
  createdAt: EpochMsSchema,
  updatedAt: EpochMsSchema,
});

export const MemberRoleSchema = z.enum(["editor", "viewer"]);

/** `stations/{stationId}/members/{uid}`. */
export const StationMemberSchema = z.strictObject({
  uid: UidSchema,
  role: MemberRoleSchema,
  addedBy: UidSchema,
  addedAt: EpochMsSchema,
});

/** Transfer id: a random id (see {@link RandomIdSchema}). */
export const TransferIdSchema = RandomIdSchema;

/** `ownershipOffers/{stationId}` — a pending offer; it gives no right until accepted (spec 0106). */
export const OwnershipOfferSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  stationId: StationIdSchema,
  stationName: z.string().min(1).max(120),
  from: UidSchema,
  to: UidSchema,
  createdAt: EpochMsSchema,
});

/** `ownershipTransfers/{id}` — immutable audit record of a transfer (ADR-009 rule 3). */
export const OwnershipTransferSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: TransferIdSchema,
  stationId: StationIdSchema,
  from: UidSchema,
  to: UidSchema,
  createdAt: EpochMsSchema,
});

/**
 * `publicStations/{stationId}` — what anonymous visitors may read. Location is already rounded to
 * the owner's precision; no email, uid list, or exact coordinates.
 */
/** At most this many streams are listed in a public projection (spec 0107 FR2). */
export const PUBLIC_STREAMS_MAX = 20;

/** A stream as visitors see it: no label, name or account id. */
export const PublicStreamSchema = z.strictObject({
  id: RandomIdSchema,
  deviceType: IdSchema,
  history: z.boolean(),
});

export const PublicStationSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    id: StationIdSchema,
    name: z.string().min(1).max(120),
    precision: PublicPrecisionSchema,
    /** Only for `exact` and `approximate` (rounded for `approximate`). */
    point: z
      .strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
      .optional(),
    city: z.string().min(1).max(120).optional(),
    countryCode: CountryCodeSchema.optional(),
    deviceCount: z.number().int().nonnegative(),
    active: z.boolean(),
    /** Absent in projections written before spec 0107. */
    streams: z.array(PublicStreamSchema).max(PUBLIC_STREAMS_MAX).optional(),
    /** Only for experiments; without the route unless the precision is `exact`. */
    experiment: ExperimentSchema.optional(),
    updatedAt: EpochMsSchema,
  })
  .superRefine((p, ctx) => {
    if (p.experiment?.route !== undefined && p.precision !== "exact") {
      ctx.addIssue({
        code: "custom",
        message: "route needs exact precision",
        path: ["experiment"],
      });
    }
    const has = {
      point: p.point !== undefined,
      city: p.city !== undefined,
      country: p.countryCode !== undefined,
    };
    const expected: Record<PublicPrecision, typeof has> = {
      exact: { point: true, city: true, country: true },
      approximate: { point: true, city: true, country: true },
      city: { point: false, city: true, country: true },
      country: { point: false, city: false, country: true },
      hidden: { point: false, city: false, country: false },
    };
    const want = expected[p.precision];
    for (const key of ["point", "city", "country"] as const) {
      if (has[key] !== want[key]) {
        ctx.addIssue({
          code: "custom",
          message: `precision "${p.precision}" ${want[key] ? "requires" : "forbids"} ${key}`,
          path: [key === "country" ? "countryCode" : key],
        });
      }
    }
  });

export type Visibility = z.infer<typeof VisibilitySchema>;
export type StationLocation = z.infer<typeof StationLocationSchema>;
export type Station = z.infer<typeof StationSchema>;
export type MemberRole = z.infer<typeof MemberRoleSchema>;
export type StationMember = z.infer<typeof StationMemberSchema>;
export type OwnershipOffer = z.infer<typeof OwnershipOfferSchema>;
export type OwnershipTransfer = z.infer<typeof OwnershipTransferSchema>;
export type PublicStream = z.infer<typeof PublicStreamSchema>;
export type PublicStation = z.infer<typeof PublicStationSchema>;

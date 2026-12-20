/**
 * Operations records (spec 0099): usage readings for the quota monitor and admin announcements.
 */
import { z } from "zod";
import { EpochMsSchema, IdSchema, SchemaVersionSchema, UidSchema } from "./primitives.js";

/** The figures a reading may hold; the same ids as `@muonhub/operations` `ResourceId`. */
export const UsageResourceSchema = z.enum([
  "rtdbStorageBytes",
  "rtdbDownloadBytesMonth",
  "rtdbConnectionsPeak",
  "firestoreStorageBytes",
  "firestoreReadsDay",
  "firestoreWritesDay",
  "firestoreDeletesDay",
  "firestoreEgressBytesMonth",
  "hostingStorageBytes",
  "hostingTransferBytesDay",
  "authMonthlyActiveUsers",
]);

const Figure = z.number().finite().nonnegative().max(1e15);

/**
 * `usageReadings/{id}` (Firestore), create-only: figures read at `takenAt` from the Firebase
 * console (`console`, typed by an admin) or from Cloud Monitoring (`monitoring`, the manual job).
 */
export const UsageReadingSchema = z.strictObject({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  takenAt: EpochMsSchema,
  source: z.enum(["console", "monitoring"]),
  recordedBy: UidSchema,
  values: z
    .partialRecord(UsageResourceSchema, Figure)
    .refine((v) => Object.keys(v).length >= 1, { message: "at least one figure" }),
  note: z.string().trim().max(200).optional(),
});

/**
 * `announcements/{id}` (Firestore): a notice to every visitor between `startsAt` and `endsAt`.
 * The text never changes; an admin ends an announcement by moving `endsAt` to now.
 */
export const AnnouncementSchema = z
  .strictObject({
    schemaVersion: SchemaVersionSchema,
    id: IdSchema,
    text: z.string().trim().min(1).max(500),
    level: z.enum(["info", "warning"]),
    startsAt: EpochMsSchema,
    endsAt: EpochMsSchema,
    createdBy: UidSchema,
    createdAt: EpochMsSchema,
  })
  .refine((a) => a.endsAt > a.startsAt, { message: "endsAt must be after startsAt" });

export type UsageResource = z.infer<typeof UsageResourceSchema>;
export type UsageReading = z.infer<typeof UsageReadingSchema>;
export type Announcement = z.infer<typeof AnnouncementSchema>;

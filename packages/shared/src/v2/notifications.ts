/**
 * Notifications (spec 0105 FR1): one record per person at `users/{uid}/notifications/{id}`,
 * written only by the jobs (they bypass the rules: every record passes this schema first).
 */
import { z } from "zod";
import { EpochMsSchema, IdSchema, SchemaVersionSchema, StationIdSchema } from "./primitives.js";
import { StreamIdSchema } from "./stream.js";

const base = {
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  createdAt: EpochMsSchema,
  /** Set once by its owner. */
  readAt: EpochMsSchema.optional(),
};

export const NotificationSchema = z.discriminatedUnion("kind", [
  /** A live stream stopped reporting: the agent was last seen at `since`. */
  z.strictObject({
    ...base,
    kind: z.literal("silence"),
    streamId: StreamIdSchema,
    stationId: StationIdSchema,
    since: EpochMsSchema,
  }),
  /** Admins: the daily integrity check of `day` found `findings` disagreements. */
  z.strictObject({
    ...base,
    kind: z.literal("integrity"),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    findings: z.number().int().min(1),
  }),
]);

export type Notification = z.infer<typeof NotificationSchema>;
export const NOTIFICATION_LIST_MAX = 50;

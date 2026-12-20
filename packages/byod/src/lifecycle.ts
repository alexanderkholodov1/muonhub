/**
 * Catalogue lifecycle (spec 0098 FR5): who may move a device type to which status. The Firestore
 * rules enforce the same table; the web uses it to offer only the allowed actions.
 */
import type { v2 } from "@muonhub/shared";

export type CatalogueActor = "author" | "admin" | "other";

const AUTHOR: Partial<Record<v2.DeviceTypeStatus, v2.DeviceTypeStatus[]>> = {
  draft: ["community"],
  community: ["review", "draft"],
  review: ["draft"],
};
const ADMIN_TARGETS: v2.DeviceTypeStatus[] = ["draft", "community", "review", "verified"];

/** Statuses an actor may set from `from`; built-in types never change. */
export function allowedTransitions(
  from: v2.DeviceTypeStatus,
  actor: CatalogueActor,
): v2.DeviceTypeStatus[] {
  if (from === "builtin") return [];
  if (actor === "admin") return ADMIN_TARGETS.filter((s) => s !== from);
  if (actor === "author") return AUTHOR[from] ?? [];
  return [];
}

/** Statuses anyone signed in may read (besides their own drafts). */
export const SHARED_STATUSES: readonly v2.DeviceTypeStatus[] = [
  "builtin",
  "community",
  "review",
  "verified",
];
/** Statuses readable without an account. */
export const PUBLIC_STATUSES: readonly v2.DeviceTypeStatus[] = ["builtin", "verified"];

/** Unresolved reports of a type (the "open reports" label, computed, never stored). */
export function openReports(feedback: readonly v2.DeviceTypeFeedback[]): number {
  return feedback.filter((f) => f.kind === "report" && !f.resolved).length;
}

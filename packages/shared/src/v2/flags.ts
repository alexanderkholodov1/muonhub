/**
 * Feature flags (OPS-14, D13): kept in Firebase Remote Config, never in Firestore. Each flag has a
 * default that holds whenever Remote Config cannot be read, so a flag can only ever turn on what an
 * admin published.
 */
export const FEATURE_FLAG_DEFAULTS = {
  /** B-M4-10 proof of concept: raw cloud upload, admin-authorized (D11). */
  rawCloudUpload: false,
  /** B-M4-11 proof of concept: Bring Your Own DataBase (D11). */
  bringYourOwnDatabase: false,
} as const satisfies Record<string, boolean>;

export type FeatureFlag = keyof typeof FEATURE_FLAG_DEFAULTS;
export type FeatureFlags = Record<FeatureFlag, boolean>;
export const FEATURE_FLAGS = Object.keys(FEATURE_FLAG_DEFAULTS) as FeatureFlag[];

/** Reads a Remote Config string value as a flag: only "true" turns a flag on. */
export function flagValue(raw: string | undefined, fallback: boolean): boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

/**
 * Public configuration (spec 0088 FR2). Each variable is read literally so that Next.js inlines it
 * into the static export; the values are public by design (protected by the security rules).
 */
import { z } from "zod";

const nonEmpty = z.string().trim().min(1);
const port = z.coerce.number().int().min(1).max(65_535);

export const PublicConfigSchema = z.object({
  FIREBASE_API_KEY: nonEmpty,
  FIREBASE_AUTH_DOMAIN: nonEmpty,
  FIREBASE_PROJECT_ID: nonEmpty,
  FIREBASE_DATABASE_URL: z.url(),
  FIREBASE_APP_ID: nonEmpty,
  USE_EMULATORS: z.enum(["0", "1"]).default("0"),
  /** Host of the local emulators when USE_EMULATORS is "1" (a demo machine's address). */
  EMULATOR_HOST: z
    .string()
    .regex(/^[A-Za-z0-9.-]+$/)
    .default("127.0.0.1"),
  EMULATOR_AUTH_PORT: port.default(9099),
  EMULATOR_FIRESTORE_PORT: port.default(8080),
  EMULATOR_DATABASE_PORT: port.default(9000),
  AUTH_GOOGLE: z.enum(["0", "1"]).default("0"),
  /** reCAPTCHA Enterprise key id for App Check (OPS-14); without it no App Check token is sent. */
  APP_CHECK_SITE_KEY: nonEmpty.optional(),
});

export type PublicConfig = z.infer<typeof PublicConfigSchema>;

export type ConfigResult = { ok: true; config: PublicConfig } | { ok: false; missing: string[] };

/** Raw values as Next.js inlines them; `undefined` when the variable was not set at build time. */
export function readRawConfig(): Record<keyof PublicConfig, string | undefined> {
  return {
    FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    FIREBASE_DATABASE_URL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
    FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    USE_EMULATORS: process.env.NEXT_PUBLIC_USE_EMULATORS,
    EMULATOR_HOST: process.env.NEXT_PUBLIC_EMULATOR_HOST,
    EMULATOR_AUTH_PORT: process.env.NEXT_PUBLIC_EMULATOR_AUTH_PORT,
    EMULATOR_FIRESTORE_PORT: process.env.NEXT_PUBLIC_EMULATOR_FIRESTORE_PORT,
    EMULATOR_DATABASE_PORT: process.env.NEXT_PUBLIC_EMULATOR_DATABASE_PORT,
    AUTH_GOOGLE: process.env.NEXT_PUBLIC_AUTH_GOOGLE,
    APP_CHECK_SITE_KEY: process.env.NEXT_PUBLIC_APP_CHECK_SITE_KEY,
  };
}

/** Validates once; the failure names every missing or invalid variable (`NEXT_PUBLIC_…`). */
export function parseConfig(raw: Readonly<Record<string, string | undefined>>): ConfigResult {
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== undefined && v !== ""),
  );
  const result = PublicConfigSchema.safeParse(cleaned);
  if (result.success) return { ok: true, config: result.data };
  const missing = [...new Set(result.error.issues.map((i) => String(i.path[0])))].map(
    (k) => `NEXT_PUBLIC_${k}`,
  );
  return { ok: false, missing };
}

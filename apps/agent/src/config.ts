/**
 * Agent configuration (spec 0087 FR1, FR2, FR9, FR15, FR19). Validated with zod; unknown keys are
 * rejected so a typo never silently falls back to a default.
 *
 * Two layers: the administrator's file (`/etc/muonhub/agent.json`, read-only for the service) and
 * the stream binding written by the setup wizard into the state directory (`binding.json`).
 */
import { defaultLayout } from "./platform/paths.js";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  decodeChannelMap,
  defaultChannelMap,
  validateGeometry,
  type TelescopeGeometry,
} from "@muonhub/muography";
import { v2 } from "@muonhub/shared";

const Port = z.number().int().min(1).max(65535);

export const SourceConfigSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("serial"),
    /** Stable path, e.g. `/dev/serial/by-id/usb-Arduino_...` (never `/dev/ttyACM0`). */
    path: z.string().min(1).max(512),
    /** Baud rate; default comes from the device type (v5 reads at 9600). */
    baud: z.number().int().positive().optional(),
  }),
  z.strictObject({
    kind: z.literal("virtual"),
    /** Name of a simulator preset (spec 0086). */
    preset: z.string().min(1).max(64).default("disruptions"),
    seed: z.number().int().optional(),
    /** Simulated seconds per wall-clock second; omitted = as fast as possible. */
    speed: z.number().positive().optional(),
  }),
]);

export const FirebaseConfigSchema = z.strictObject({
  apiKey: z.string().min(1),
  projectId: z.string().min(1),
  databaseURL: z.string().min(1),
  authDomain: z.string().optional(),
  appId: z.string().optional(),
  emulators: z
    .strictObject({
      auth: z.string().optional(),
      firestore: z.strictObject({ host: z.string(), port: Port }).optional(),
      database: z.strictObject({ host: z.string(), port: Port }).optional(),
    })
    .optional(),
});

/**
 * v5 site origins allowed to open the compatibility bridge (spec 0087 FR19). `"null"` (file:// pages
 * and sandboxed frames, which any web page can produce) is deliberately NOT here: an administrator
 * who needs it adds it explicitly to `bridge.allowedOrigins`.
 */
export const DEFAULT_BRIDGE_ORIGINS: readonly string[] = [
  "https://munhub-lab.web.app",
  "https://munhub-1.web.app",
  "https://munhub-1.firebaseapp.com",
];

export const AgentConfigSchema = z.strictObject({
  stateDir: z.string().min(1).default(defaultLayout().stateDir),
  runtimeDir: z.string().min(1).default(defaultLayout().runtimeDir),
  logLevel: z.enum(["debug", "info", "warn", "error"]).default("info"),
  /** Built-in device type id (`cosmicwatch-v2`, `cosmicwatch-v3x`, `munra`). */
  deviceType: z.string().min(1).default("munra"),
  source: SourceConfigSchema,
  /** Silence window in seconds before "device silent" (default 120, derived from the rate). */
  silenceWindowSec: z.number().int().min(5).max(3600).default(120),
  /** Optional identity set by the administrator; otherwise `binding.json` from the wizard. */
  binding: z
    .strictObject({
      streamId: v2.StreamIdSchema,
      stationId: v2.StationIdSchema,
      deviceId: v2.IdSchema,
    })
    .optional(),
  firebase: FirebaseConfigSchema.optional(),
  panel: z
    .strictObject({ enabled: z.boolean().default(true), port: Port.default(8787) })
    .prefault({}),
  bridge: z
    .strictObject({
      enabled: z.boolean().default(false),
      port: Port.default(8765),
      allowedOrigins: z.array(z.string()).default([...DEFAULT_BRIDGE_ORIGINS]),
    })
    .prefault({}),
  mirror: z.strictObject({ enabled: z.boolean().default(true) }).prefault({}),
  /** `rtc: true` on a station with a battery-backed real-time clock and no network (spec 0100). */
  clock: z.strictObject({ rtc: z.boolean().default(false) }).prefault({}),
  /**
   * The telescope of a muograph as it is mounted (spec 0096): without it the hits are kept and no
   * tracks are published, because a wrong tilt gives a wrong opacity.
   */
  muography: z
    .strictObject({
      label: z.string().min(1).max(80),
      nx: z.number().int().min(1).max(16),
      ny: z.number().int().min(1).max(16),
      pitchCm: z.number().positive(),
      stripWidthCm: z.number().positive(),
      stationZCm: z.array(z.number()).min(2).max(8),
      pointing: z.strictObject({ zenithDeg: z.number(), azimuthDeg: z.number() }),
      /** Per device channel: station, axis, strip ("0x3"). Default: station by station, X then Y. */
      channelMap: z.array(z.string()).max(256).optional(),
    })
    .optional(),
  disk: z
    .strictObject({
      lowBytes: z.number().int().positive().default(2_000_000_000),
      floorBytes: z.number().int().positive().default(200_000_000),
    })
    .prefault({}),
  storage: z
    .strictObject({ driver: z.enum(["node:sqlite", "better-sqlite3"]).default("node:sqlite") })
    .prefault({}),
});

export type AgentConfig = z.infer<typeof AgentConfigSchema>;
export type SourceConfig = z.infer<typeof SourceConfigSchema>;

export function parseConfig(raw: unknown): AgentConfig {
  const parsed = AgentConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`invalid agent configuration: ${detail}`);
  }
  if (parsed.data.disk.floorBytes >= parsed.data.disk.lowBytes) {
    throw new Error("invalid agent configuration: disk.floorBytes must be below disk.lowBytes");
  }
  try {
    telescopeGeometry(parsed.data);
  } catch (error) {
    throw new Error(`invalid agent configuration: muography: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return parsed.data;
}

/** The configured telescope, checked; null when none is configured. */
export function telescopeGeometry(config: AgentConfig): TelescopeGeometry | null {
  const m = config.muography;
  if (m === undefined) return null;
  const geometry: TelescopeGeometry = {
    ...m,
    channelMap:
      m.channelMap === undefined
        ? defaultChannelMap(m.stationZCm.length, m.nx, m.ny)
        : decodeChannelMap(m.channelMap),
  };
  validateGeometry(geometry);
  return geometry;
}

export async function loadConfig(path: string): Promise<AgentConfig> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw new Error(`cannot read configuration ${path}: ${(error as Error).message}`, {
      cause: error,
    });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`configuration ${path} is not valid JSON: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return parseConfig(json);
}

export const BindingSchema = z.strictObject({
  streamId: v2.StreamIdSchema,
  stationId: v2.StationIdSchema,
  deviceId: v2.IdSchema,
  deviceTypeId: z.string().min(1).optional(),
});
export type Binding = z.infer<typeof BindingSchema>;

/** `/etc/muonhub/agent.json` on Linux; per platform elsewhere (spec 0104 FR1). */
export const DEFAULT_CONFIG_PATH = defaultLayout().configPath;

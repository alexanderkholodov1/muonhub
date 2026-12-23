/** Builds the real daemon from the configuration file (serial or virtual source, Firebase provider). */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import { v2 as dp } from "@muonhub/data-provider";
import { plannedMuograph } from "@muonhub/muography";
import { v2 } from "@muonhub/shared";
import { Agent } from "./agent.js";
import { createSystemClockProbe } from "./clock/clock.js";
import {
  BindingSchema,
  loadConfig,
  telescopeGeometry,
  type AgentConfig,
  type Binding,
} from "./config.js";
import { Daemon } from "./daemon.js";
import { createStatfsProbe } from "./disk.js";
import { createLogger } from "./log.js";
import { adoptListenFd } from "./panel/activation.js";
import { loadOrCreatePanelToken } from "./panel/token.js";
import { createSetupApi } from "./panel/setup.js";
import { builtinDeviceType } from "./parsing/parser.js";
import { Reporter } from "./reporter.js";
import { createSerialFactory } from "./sources/serial.js";
import { createVirtualFactory } from "./sources/virtual.js";
import { attachMuography } from "./muography/attach.js";
import { sqliteOutbox } from "./muography/outbox.js";
import { loadOwnStorage } from "./raw/own.js";
import { attachRawUpload } from "./raw/uploader.js";
import type { SourceFactory } from "./sources/types.js";
import { openLocalStore } from "./store/sqlite.js";
import type { RefreshTokenSupport } from "./sync/auth.js";
import { createFileCredentialStore } from "./sync/credentials.js";

/**
 * The build the agent reports with its sessions: written to `dist/build-info.json` by the build from the
 * git tags (scripts/build-version.mjs, ADR-010); "dev" when it runs from the sources.
 */
export const AGENT_VERSION: string = readBuildVersion();

function readBuildVersion(): string {
  try {
    const info: unknown = JSON.parse(
      readFileSync(new URL("./build-info.json", import.meta.url), "utf8"),
    );
    const version = (info as { version?: unknown }).version;
    return typeof version === "string" && version.length > 0 && version.length <= 64
      ? version
      : "dev";
  } catch {
    return "dev";
  }
}

export function stateFile(config: AgentConfig, name: string): string {
  return join(config.stateDir, name);
}

export function loadBinding(config: AgentConfig): Binding | null {
  if (config.binding !== undefined) return config.binding;
  const path = stateFile(config, "binding.json");
  if (!existsSync(path)) return null;
  return BindingSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** The Firebase provider of the agent's configuration (session restore on), or null. */
export function firebaseProvider(config: AgentConfig): dp.DataProviderV2 | null {
  const fb = config.firebase;
  return fb === undefined
    ? null
    : dp.createFirebaseProviderV2({
        apiKey: fb.apiKey,
        projectId: fb.projectId,
        databaseURL: fb.databaseURL,
        sessionRestore: true,
        ...(fb.authDomain === undefined ? {} : { authDomain: fb.authDomain }),
        ...(fb.appId === undefined ? {} : { appId: fb.appId }),
        ...(fb.emulators === undefined
          ? {}
          : {
              emulators: {
                ...(fb.emulators.auth === undefined ? {} : { auth: fb.emulators.auth }),
                ...(fb.emulators.firestore === undefined
                  ? {}
                  : { firestore: fb.emulators.firestore }),
                ...(fb.emulators.database === undefined ? {} : { database: fb.emulators.database }),
              },
            }),
      });
}

export async function buildDaemon(
  configPath: string,
  hooks: { onRestartRequested?: () => void } = {},
): Promise<{ daemon: Daemon; config: AgentConfig }> {
  const config = await loadConfig(configPath);
  mkdirSync(config.stateDir, { recursive: true, mode: 0o700 });
  const logger = createLogger({ level: config.logLevel });
  const reporter = new Reporter(logger);
  const binding = loadBinding(config);
  const deviceType = builtinDeviceType(binding?.deviceTypeId ?? config.deviceType, [
    ...v2.BUILTIN_DEVICE_TYPES,
    v2.MUOGRAPH_ASSUMED,
  ]);
  if (deviceType.sampling !== undefined) {
    // A sampled device (spec 0097) delivers frames of samples, never events: it has its own loop.
    throw new Error(`device type ${deviceType.id} is a sampled type: run "muonhub-agent sampled"`);
  }
  const store = await openLocalStore({
    path: stateFile(config, "agent.db"),
    driver: config.storage.driver,
  });

  const factory: SourceFactory =
    config.source.kind === "serial"
      ? createSerialFactory({
          path: config.source.path,
          baud: config.source.baud ?? deviceType.transport.baud,
        })
      : createVirtualFactory({
          preset: config.source.preset,
          seed: config.source.seed,
          speed: config.source.speed,
        });
  const synthetic = config.source.kind === "virtual";

  const provider = firebaseProvider(config);
  // The Firebase provider (created with sessionRestore) exports and restores the refresh token.
  const refresh: RefreshTokenSupport | null = provider;
  const credentials = createFileCredentialStore(stateFile(config, "credentials"));

  const agent = new Agent({
    version: AGENT_VERSION,
    deviceType,
    streamId: binding?.streamId ?? null,
    deviceId: binding?.deviceId ?? "unbound",
    store,
    reporter,
    factory,
    provider,
    refresh,
    credentials,
    clockProbe: createSystemClockProbe(),
    diskProbe: createStatfsProbe(config.stateDir),
    silenceWindowMs: config.silenceWindowSec * 1000,
    disk: config.disk,
    holdForClock: !synthetic,
    rtcClock: config.clock.rtc,
    synthetic,
    bootTimeMs: Date.now() - uptime() * 1000,
  });
  // Muography lane (spec 0096): only for device types that produce multichannel hits.
  const geometry = telescopeGeometry(config) ?? (synthetic ? plannedMuograph() : null);
  if (!v2.isMultichannelHitType(deviceType) || binding?.streamId === undefined) {
    // Nothing to reconstruct, or nowhere to publish it.
  } else if (geometry === null) {
    reporter.report(
      "warn",
      "muography-geometry",
      'hits are recorded but no tracks are published: describe the telescope and where it points in "muography" of the configuration',
    );
  } else {
    attachMuography(agent, {
      geometry,
      deviceType,
      streamId: binding.streamId,
      agentVersion: AGENT_VERSION,
      synthetic,
      outbox: await sqliteOutbox(stateFile(config, "muography.db")),
      provider,
    });
  }
  // Complete recordings (spec 0108): only when whoever records chose them for this stream.
  if (provider !== null && binding?.streamId !== undefined) {
    const own = loadOwnStorage(config);
    attachRawUpload(agent, {
      streamId: binding.streamId,
      provider:
        own === null
          ? provider
          : { getStream: (id) => provider.getStream(id), putRawPiece: (u) => own.putRawPiece(u) },
    });
  }
  const setup =
    provider !== null && agent.auth !== null
      ? createSetupApi({
          provider,
          auth: agent.auth,
          deviceTypes: v2.BUILTIN_DEVICE_TYPES,
          bindingPath: stateFile(config, "binding.json"),
          onBound: () => hooks.onRestartRequested?.(),
        })
      : null;
  const daemon = new Daemon({
    agent,
    config,
    panelToken: loadOrCreatePanelToken(stateFile(config, "panel-token")),
    setup,
    panelFd: adoptListenFd(),
  });
  return { daemon, config };
}

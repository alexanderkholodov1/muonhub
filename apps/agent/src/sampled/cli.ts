/**
 * `muonhub-agent sampled` (spec 0097 FR11): runs the sampled-stream ingest for a sampled device
 * type (the seismic sensor) with a serial port or the virtual seismometer.
 *
 *   muonhub-agent sampled --config <file> [--retention-days 30]
 *
 * The configuration's `deviceType` must be a sampled type (e.g. `seismometer-generic`); a virtual
 * source uses the seismometer presets `quiet`, `events` or `disruptions`. Without a binding or a
 * Firebase configuration the data stays local (nothing is uploaded).
 */
import { mkdirSync } from "node:fs";
import { uptime } from "node:os";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { createSystemClockProbe } from "../clock/clock.js";
import { loadConfig } from "../config.js";
import { createLogger } from "../log.js";
import { builtinDeviceType } from "../parsing/parser.js";
import { Reporter } from "../reporter.js";
import { AGENT_VERSION, loadBinding, stateFile } from "../runtime.js";
import { createSerialFactory } from "../sources/serial.js";
import type { AgentLineSource } from "../sources/types.js";
import { openNodeSqlite } from "../store/sqlite.js";
import { AuthManager } from "../sync/auth.js";
import { createFileCredentialStore } from "../sync/credentials.js";
import { newSessionId } from "../session/pipeline.js";
import { SampledIngest } from "./ingest.js";
import { recoverSampledSessions } from "./recovery.js";
import { runSampled } from "./runner.js";
import { SampledStore } from "./store.js";
import { SampledUploader } from "./uploader.js";

const PRESETS = ["quiet", "events", "disruptions"] as const;

export async function runSampledCommand(
  configPath: string,
  options: { retentionDays?: number; print: (line: string) => void; signal?: AbortSignal },
): Promise<number> {
  const config = await loadConfig(configPath);
  mkdirSync(config.stateDir, { recursive: true, mode: 0o700 });
  const deviceType = builtinDeviceType(config.deviceType, v2.BUILTIN_DEVICE_TYPES);
  if (deviceType.sampling === undefined) {
    options.print(`device type ${deviceType.id} is not a sampled type; use "muonhub-agent run"`);
    return 1;
  }
  const binding = loadBinding(config);
  const streamId = binding?.streamId ?? null;
  let source: AgentLineSource;
  const synthetic = config.source.kind === "virtual";
  if (config.source.kind === "serial") {
    source = await createSerialFactory({
      path: config.source.path,
      baud: config.source.baud ?? deviceType.transport.baud,
    }).open();
  } else {
    const sim = await import("@muonhub/simulator");
    const preset = config.source.preset as (typeof PRESETS)[number];
    if (!PRESETS.includes(preset)) {
      options.print(`unknown seismometer preset "${preset}" (${PRESETS.join(", ")})`);
      return 1;
    }
    const seismometer = sim.createVirtualSeismometer({
      config: sim.seismometerPreset(preset, Date.now(), config.source.seed ?? 20261219),
      ...(config.source.speed === undefined
        ? {}
        : { pacing: sim.realTimePacing(config.source.speed) }),
    });
    source = {
      synthetic: true,
      [Symbol.asyncIterator]: () => seismometer[Symbol.asyncIterator](),
      close: () => seismometer.close(),
    };
  }
  const store = new SampledStore(await openNodeSqlite(stateFile(config, "sampled.db")));
  for (const id of recoverSampledSessions(store, Date.now() - uptime() * 1000))
    options.print(`closed a session left open by a crash: ${id}`);
  const reporter = new Reporter(createLogger({ level: config.logLevel }));
  let uploader: SampledUploader | null = null;
  const fb = config.firebase;
  let provider: dp.DataProviderV2 | null = null;
  let stopAuth = (): void => undefined;
  if (fb !== undefined && streamId !== null) {
    provider = dp.createFirebaseProviderV2({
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
    const auth = new AuthManager(
      provider,
      provider,
      createFileCredentialStore(stateFile(config, "credentials")),
      reporter,
    );
    auth.start();
    const restored = await auth.restore();
    options.print(`sign-in: ${restored} (data is stored locally in any case)`);
    const { others } = store.pendingByStream(streamId);
    if (others > 0)
      options.print(
        `${others} item(s) recorded for another stream (or before binding) stay on this machine; bind that stream again to send them`,
      );
    stopAuth = () => auth.stop();
    uploader = new SampledUploader({ store, provider, streamId, session: () => auth.validate() });
  } else {
    options.print("no binding or Firebase configuration: the data stays on this machine");
  }
  // Time provenance of the session (B-SE-03): the system clock's synchronization at the start.
  const reading = synthetic ? null : await createSystemClockProbe().read();
  const timeProvenance: v2.TimeProvenance =
    reading !== null && reading.synchronized
      ? {
          source: "ntp",
          offsetMs: reading.offsetMs,
          ...(reading.driftPpm === undefined ? {} : { driftPpm: reading.driftPpm }),
          measuredAt: Date.now(),
        }
      : { source: "none", offsetMs: 0, measuredAt: Date.now() };
  const report = await runSampled({
    source,
    store,
    uploader,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.retentionDays === undefined ? {} : { retentionDays: options.retentionDays }),
    ingest: new SampledIngest({
      store,
      deviceType,
      streamId: streamId ?? "localUnboundSampledStream",
      sessionId: newSessionId(),
      newSessionId,
      agentVersion: AGENT_VERSION,
      timeProvenance,
      synthetic,
    }),
    log: options.print,
  });
  const declared = deviceType.sampling.rateHz;
  if (
    report.measuredRateHz !== undefined &&
    Math.abs(report.measuredRateHz / declared - 1) > 1e-4
  ) {
    options.print(
      `the device sends ${report.measuredRateHz.toFixed(3)} samples/s and its type declares ${declared}: minutes are discarded when the counts do not match`,
    );
  }
  stopAuth();
  store.close();
  await provider?.close();
  // A lost detector is a failure, so a service that starts the agent starts it again.
  return report.invalid.length > 0 || report.endReason === "usbLoss" ? 1 : 0;
}

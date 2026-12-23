/**
 * `muonhub-agent import <file>` (spec 0103): stage a detector file locally, check it, create its
 * history stream and upload it. Every step can be run again: the import's store lives in
 * `<stateDir>/imports/<file sha>/` and remembers where it got to.
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import type { AgentConfig } from "../config.js";
import { createLogger } from "../log.js";
import { builtinDeviceType } from "../parsing/parser.js";
import { Reporter } from "../reporter.js";
import { AGENT_VERSION, firebaseProvider, loadBinding, stateFile } from "../runtime.js";
import { openLocalStore } from "../store/sqlite.js";
import type { LocalStore } from "../store/types.js";
import { AuthManager } from "../sync/auth.js";
import { createFileCredentialStore } from "../sync/credentials.js";
import { Uploader } from "../sync/uploader.js";
import {
  IMPORT_FORMATS,
  ImportError,
  parseUtcOffset,
  parseZonedInstant,
  type ImportFormat,
} from "./formats.js";
import {
  describeStage,
  hashFile,
  isJson,
  importSessionIds,
  refusal,
  stageFile,
  type StageReport,
} from "./importer.js";
import { createStatfsProbe } from "../disk.js";
import { describeV5, listV5Profiles, stageV5, type V5Report } from "./v5.js";

/** Internal: the file is already on the server (the staging is discarded, exit 0). */
const HOUR_MS = 3_600_000;
const ALREADY = -1;
/** The same file is half imported, by another machine or by a staging that is gone. */
const UNFINISHED = -2;

export const IMPORT_USAGE =
  "usage: muonhub-agent import <file> [--format agent-mirror|v5-bridge|detector-log] [--utc-offset ±HH:MM] [--start ISO-with-zone] [--stream history-stream-id] [--dry-run] [--config path]\n       muonhub-agent import <v5-export.json> [--v5-profile name [--from ISO-with-zone] [--until ISO-with-zone]] [--stream id] [--dry-run]";

/** Without progress for this long the upload stops; running the command again resumes it. */
const STALL_MS = 5 * 60_000;

export interface ImportArgs {
  file: string;
  format?: ImportFormat;
  utcOffsetMin?: number;
  start?: number;
  stream?: string;
  dryRun: boolean;
  /** A profile of a v5 database export (spec 0111). */
  v5Profile?: string;
  from?: number;
  until?: number;
}

export function parseImportArgs(args: readonly string[]): ImportArgs {
  const valueOf = (name: string): string | undefined => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    const v = args[i + 1];
    if (v === undefined || v.startsWith("--")) throw new ImportError(`${name} needs a value`);
    return v;
  };
  const file = args[0];
  if (file === undefined || file.startsWith("--")) throw new ImportError(IMPORT_USAGE);
  const format = valueOf("--format");
  if (format !== undefined && !(IMPORT_FORMATS as readonly string[]).includes(format)) {
    throw new ImportError(`unknown --format ${format}`);
  }
  const offset = valueOf("--utc-offset");
  const start = valueOf("--start");
  const stream = valueOf("--stream");
  const v5Profile = valueOf("--v5-profile");
  const from = valueOf("--from");
  const until = valueOf("--until");
  if (v5Profile === undefined && (from !== undefined || until !== undefined)) {
    throw new ImportError("--from and --until go with --v5-profile");
  }
  if (stream !== undefined && !/^[A-Za-z0-9]{20,64}$/.test(stream)) {
    throw new ImportError("--stream must be a stream id");
  }
  return {
    file,
    ...(format === undefined ? {} : { format: format as ImportFormat }),
    ...(offset === undefined ? {} : { utcOffsetMin: parseUtcOffset(offset) }),
    ...(start === undefined ? {} : { start: parseZonedInstant(start, "--start") }),
    ...(stream === undefined ? {} : { stream }),
    ...(v5Profile === undefined ? {} : { v5Profile }),
    ...(from === undefined ? {} : { from: parseZonedInstant(from, "--from") }),
    ...(until === undefined ? {} : { until: parseZonedInstant(until, "--until") }),
    dryRun: args.includes("--dry-run"),
  };
}

const META = {
  state: "import.state",
  stream: "import.stream",
  /** "1": the import creates its history stream (no --stream). */
  created: "import.created",
  report: "import.report",
} as const;

export interface ImportDeps {
  config: AgentConfig;
  print: (line: string) => void;
  /** Tests: a provider instead of the configured Firebase one, and a credential-free auth. */
  provider?: dp.DataProviderV2 | null;
  auth?: AuthManager;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Runs the command; returns the process exit code. */
export async function runImport(args: ImportArgs, d: ImportDeps): Promise<number> {
  const { config, print } = d;
  const now = d.now ?? Date.now;
  const binding = loadBinding(config);
  if (binding === null) {
    print("this agent is not bound to a station yet: bind it in its panel first");
    return 2;
  }
  const deviceType = builtinDeviceType(binding.deviceTypeId ?? config.deviceType, [
    ...v2.BUILTIN_DEVICE_TYPES,
    v2.MUOGRAPH_ASSUMED,
  ]);
  if (args.v5Profile === undefined && (args.format === "v5-export" || (await isJson(args.file)))) {
    print("this is a v5 database export: choose what to import with --v5-profile");
    for (const [name, minutes] of await listV5Profiles(args.file)) {
      print(`  ${name}: ${String(minutes)} minutes`);
    }
    return 2;
  }
  const fileSha = await hashFile(args.file);
  // One staging per profile and range of an export, one per file otherwise.
  const sha =
    args.v5Profile === undefined
      ? fileSha
      : createHash("sha256")
          .update(JSON.stringify([fileSha, args.v5Profile, args.from ?? null, args.until ?? null]))
          .digest("hex");
  const dir = join(config.stateDir, "imports", sha.slice(0, 16));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const reporter = new Reporter(createLogger({ level: config.logLevel }));
  let store: LocalStore | null = await openLocalStore({
    path: join(dir, "import.db"),
    driver: config.storage.driver,
  });
  const discard = (): void => {
    store?.close();
    store = null;
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    const state = store.getMeta(META.state);
    const staged = store.getMeta(META.stream);
    if (state === "done") {
      print(`this file was already imported into history stream ${staged ?? "?"}: nothing to do`);
      return 0;
    }
    if (staged !== null && args.stream !== undefined && args.stream !== staged) {
      print(
        `this file was staged for history stream ${staged}; run it without --stream, or not at all`,
      );
      return 2;
    }
    let report: StageReport;
    const streamId = staged ?? args.stream ?? dp.newStreamId();
    if (state === null) {
      store.setMeta(META.stream, streamId);
      if (staged === null && args.stream === undefined) store.setMeta(META.created, "1");
      try {
        const disk = createStatfsProbe(config.stateDir);
        report =
          args.v5Profile !== undefined
            ? await stageV5({
                file: args.file,
                fileSha256: fileSha,
                profile: args.v5Profile,
                ...(args.from === undefined ? {} : { from: args.from }),
                ...(args.until === undefined ? {} : { until: args.until }),
                store,
                deviceType,
                streamId,
                agentVersion: AGENT_VERSION,
              })
            : await stageFile({
                file: args.file,
                fileSha256: sha,
                store,
                reporter,
                deviceType,
                deviceId: binding.deviceId,
                streamId,
                agentVersion: AGENT_VERSION,
                gapMs: config.silenceWindowSec * 1000,
                roomLeft: async () => (await disk.freeBytes()) > config.disk.floorBytes,
                ...(args.format === undefined ? {} : { format: args.format }),
                ...(args.utcOffsetMin === undefined ? {} : { utcOffsetMin: args.utcOffsetMin }),
                ...(args.start === undefined ? {} : { start: args.start }),
              });
      } catch (e) {
        discard();
        throw e;
      }
      store.setMeta(META.report, JSON.stringify(report));
      store.setMeta(META.state, "staged");
    } else {
      report = JSON.parse(store.getMeta(META.report) ?? "null") as StageReport;
      print("resuming an import staged earlier");
    }
    const lines =
      report.format === "v5-export" ? describeV5(report as V5Report) : describeStage(report);
    for (const line of lines) print(line);
    const refused = refusal(report);
    if (refused !== null) {
      print(`import refused: ${refused}`);
      discard();
      return 1;
    }
    if (args.dryRun) {
      print("dry run: nothing uploaded");
      // An import already under way keeps its place: without it, the rest could never be uploaded.
      if (state === null) discard();
      return 0;
    }
    const code = await upload(store, streamId, sha, report, binding, d, now);
    if (code === ALREADY || code === UNFINISHED) {
      discard();
      return code === ALREADY ? 0 : 1;
    }
    return code;
  } catch (e) {
    if (e instanceof ImportError) {
      print(`import refused: ${e.message}`);
      return 1;
    }
    throw e;
  } finally {
    store?.close();
  }
}

async function upload(
  store: LocalStore,
  streamId: string,
  sha: string,
  report: StageReport,
  binding: { stationId: string; deviceId: string },
  d: ImportDeps,
  now: () => number,
): Promise<number> {
  const { config, print } = d;
  const provider = d.provider !== undefined ? d.provider : firebaseProvider(config);
  if (provider === null) {
    print("no Firebase configuration: the import stays staged on this machine");
    return 1;
  }
  const reporter = new Reporter(createLogger({ level: config.logLevel }));
  const auth =
    d.auth ??
    new AuthManager(
      provider,
      provider,
      createFileCredentialStore(stateFile(config, "credentials")),
      reporter,
    );
  if (d.auth === undefined && (await auth.restore()) !== "restored") {
    print("the agent is not signed in: sign it in from its panel, then run the same command again");
    return 1;
  }
  const minutes = store.minutesInRange(streamId, 0, Number.MAX_SAFE_INTEGER);
  const first = minutes[0]?.ts;
  const last = minutes.at(-1)?.ts;
  if (first === undefined || last === undefined) {
    print("nothing to upload");
    return 1;
  }
  if (store.getMeta("import.streamReady") === null) {
    // A stream this import creates (never read first: the rules deny reading a missing stream).
    if (store.getMeta(META.created) === "1") {
      // The same file imported before, from any machine: its first session id is derived from the
      // file, so a history stream of the station holding it already has this file's data.
      const firstSession = report.firstSession ?? importSessionIds(sha)();
      const streams = await provider.listStreams(binding.stationId);
      for (const s of streams.items) {
        if (s.origin !== "import" || s.id === streamId) continue;
        if ((await provider.getSession(s.id, firstSession)) !== null) {
          const end = await provider.readMinutes(s.id, { fromTs: last, toTs: last + 1, limit: 1 });
          if (end.items.length === 0) {
            print(
              `history stream ${s.id} holds only a part of this file: run the same command on the computer that started it; nothing uploaded`,
            );
            return UNFINISHED;
          }
          print(`this file was already imported into history stream ${s.id}: nothing uploaded`);
          return ALREADY;
        }
      }
      const station = await provider.getStation(binding.stationId);
      if (station === null) {
        print("the agent's station cannot be read: check its binding");
        return 1;
      }
      try {
        await provider.createStream(
          v2.StreamSchema.parse({
            schemaVersion: 2,
            id: streamId,
            ownerUid: station.ownerUid,
            stationId: binding.stationId,
            deviceId: binding.deviceId,
            status: "stopped",
            createdAt: now(),
            origin: "import",
          }),
          { since: first },
        );
      } catch (e) {
        // Created by an earlier run that stopped before recording it.
        if (!(e instanceof dp.DataProviderError && e.code === "already-exists")) throw e;
      }
      print(`history stream ${streamId} created on station ${binding.stationId}`);
    } else {
      const existing = await provider.getStream(streamId);
      if (existing === null) {
        print(`stream ${streamId} does not exist`);
        return 2;
      }
      if (existing.origin !== "import" || existing.stationId !== binding.stationId) {
        print(`stream ${streamId} is not a history stream of this agent's station`);
        return 2;
      }
      // Into an existing history stream only where it holds nothing yet: its hour summaries would
      // otherwise be replaced by partial ones.
      // Whole hours, because the summary of an hour is written from this import alone.
      const overlap = await provider.readMinutes(streamId, {
        fromTs: Math.floor(first / HOUR_MS) * HOUR_MS,
        toTs: (Math.floor(last / HOUR_MS) + 1) * HOUR_MS,
        limit: 1,
      });
      if (overlap.items.length > 0) {
        print(
          `stream ${streamId} already holds minutes in the hours between ${new Date(first).toISOString()} and ${new Date(last).toISOString()}: import refused. The parts of one history must meet at the start of an hour`,
        );
        return 1;
      }
    }
    store.setMeta("import.streamReady", "1");
  }

  const uploader = new Uploader({ store, provider, auth, reporter, streamId, now });
  const sleep = d.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const pendingOf = (): number =>
    Object.values(uploader.depth().pending).reduce((a, b) => a + b, 0);
  let last_ = pendingOf();
  let progressAt = now();
  print(`uploading ${String(last_)} items to history stream ${streamId}`);
  for (;;) {
    await uploader.flushOnce();
    const pending = pendingOf();
    if (pending === 0) break;
    if (uploader.status.paused) {
      print(`upload paused (${uploader.status.pausedReason ?? "?"}): run the same command again`);
      return 1;
    }
    if (pending < last_) {
      last_ = pending;
      progressAt = now();
    } else if (now() - progressAt > STALL_MS) {
      print(
        `no progress for 5 minutes (${String(pending)} items left): run the same command again`,
      );
      return 1;
    }
    await sleep(1000);
  }
  const parked = store.parkedItems(1000);
  if (parked.length > 0) {
    // Not done: the server refused these items (rules, or data already there, never overwritten).
    print(`${String(parked.length)} items were refused by the server; the import is not complete:`);
    for (const i of parked.slice(0, 10)) {
      print(`  ${i.kind} ${new Date(i.ts).toISOString()} ${i.lastError ?? ""}`);
    }
    return 1;
  }
  store.setMeta(META.state, "done");
  print(`done: ${String(report.minutes)} minutes in history stream ${streamId}`);
  print(
    "it is now in the station's history; if the detector moved or something was changed on purpose, open the recording on the website and move it to an experiment",
  );
  return 0;
}

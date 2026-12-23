#!/usr/bin/env node
/**
 * muonhub-agent — the headless daemon and its tools (spec 0087).
 *   run                   start the daemon (what the systemd unit runs)
 *   capture ...           baud scan, hex dump, column statistics, proposed device type, fixture
 *   panel-url             print the local panel address with its access token (sudo)
 *   status                print the status of the running daemon
 *   outbox list|retry|export   inspect parked items
 *   sampled               run a sampled device (seismic sensor, spec 0097): local samples, features
 *   import <file>         import a historical detector file into a history stream (spec 0103)
 *   own-storage ...       keep complete recordings in the person's own project (spec 0109)
 *   ports                 list serial ports with their USB serial numbers (for `usb-serial:`)
 *   version
 */
import { createWriteStream } from "node:fs";
import { loadConfig, DEFAULT_CONFIG_PATH } from "./config.js";
import { runCapture } from "./capture/capture.js";
import { fetchControlStatus } from "./panel/control-client.js";
import { verifyPanelListenerOn } from "./panel/listener-check.js";
import { readPanelToken } from "./panel/token.js";
import { createShutdown } from "./shutdown.js";
import { buildDaemon, AGENT_VERSION, loadBinding, stateFile } from "./runtime.js";
import { BundleError, exportBundle, importBundle } from "./bundle/bundle.js";
import { openLocalStore } from "./store/sqlite.js";
import { runSampledCommand } from "./sampled/cli.js";
import { socketAddress } from "./platform/paths.js";
import { runOwnStorage } from "./raw/own.js";
import { IMPORT_USAGE, parseImportArgs, runImport } from "./import/cli.js";
import { ImportError } from "./import/formats.js";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function configPath(args: string[]): string {
  return flag(args, "--config") ?? process.env["MUONHUB_AGENT_CONFIG"] ?? DEFAULT_CONFIG_PATH;
}

const out = (line: string): void => {
  process.stdout.write(line + "\n");
};

async function run(args: string[]): Promise<number> {
  // A bug must never leave a half-working daemon: log and exit so systemd restarts it.
  const die = (what: string, error: unknown): void => {
    process.stderr.write(
      `<3>[fatal] ${what}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exit(1);
  };
  process.on("unhandledRejection", (e) => die("unhandled rejection", e));
  process.on("uncaughtException", (e) => die("uncaught exception", e));
  let shutdown: ((reason: string) => void) | null = null;
  const { daemon } = await buildDaemon(configPath(args), {
    // After a binding the daemon restarts to pick it up: flush first, then exit (systemd restarts it).
    // The short delay lets the panel finish answering the request that saved the binding.
    onRestartRequested: () => {
      setTimeout(() => shutdown?.("binding saved, restarting"), 1500);
    },
  });
  shutdown = createShutdown({
    stop: () => daemon.stop(),
    exit: (code) => process.exit(code),
    log: out,
  });
  const stop = shutdown;
  process.on("SIGTERM", () => stop("received SIGTERM"));
  process.on("SIGINT", () => stop("received SIGINT"));
  await daemon.start();
  await daemon.agentFinished();
  // A finite (virtual) source ended: shut down cleanly.
  await daemon.stop();
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "run":
      return run(args);
    case "version":
      out(AGENT_VERSION);
      return 0;
    case "sampled": {
      const days = flag(args, "--retention-days");
      const stop = new AbortController();
      process.once("SIGTERM", () => stop.abort());
      process.once("SIGINT", () => stop.abort());
      return runSampledCommand(configPath(args), {
        print: out,
        signal: stop.signal,
        ...(days === undefined ? {} : { retentionDays: Number(days) }),
      });
    }
    case "capture": {
      const baud = flag(args, "--baud") ?? "auto";
      return runCapture({
        ...(flag(args, "--port") === undefined ? {} : { port: flag(args, "--port") as string }),
        baud: baud === "auto" ? "auto" : Number(baud),
        minutes: Number(flag(args, "--minutes") ?? "1"),
        ...(flag(args, "--from-socket") === undefined
          ? {}
          : { fromSocket: flag(args, "--from-socket") as string }),
        ...(flag(args, "--out") === undefined ? {} : { out: flag(args, "--out") as string }),
        print: out,
      });
    }
    case "panel-url": {
      const config = await loadConfig(configPath(args));
      // Without socket activation, make sure the process on the port is the service before
      // revealing the token. (Under muonhub-agent-panel.socket systemd itself holds the port.)
      if (!args.includes("--skip-listener-check")) {
        const check = verifyPanelListenerOn(process.platform, config.panel.port);
        if (!check.ok) {
          process.stderr.write(
            `refusing to print the panel token: ${check.reason}\n(for a development run use --skip-listener-check)\n`,
          );
          return 1;
        }
      }
      const token = readPanelToken(stateFile(config, "panel-token"));
      out(`http://127.0.0.1:${String(config.panel.port)}/auth?token=${token}`);
      const p = String(config.panel.port);
      out(`From another machine: ssh -L ${p}:127.0.0.1:${p} <host>, then open the address above.`);
      return 0;
    }
    case "status": {
      // Over the Unix control socket: no TCP, no token.
      const config = await loadConfig(configPath(args));
      const control = socketAddress(config.runtimeDir, "control");
      out(
        control === null ? "no control socket on this platform" : await fetchControlStatus(control),
      );
      return 0;
    }
    case "outbox": {
      if (process.getuid?.() === 0 && !args.includes("--allow-root")) {
        out(
          "run this as the service user so the database files keep their owner: sudo -u muonhub muonhub-agent outbox ...",
        );
        return 2;
      }
      const config = await loadConfig(configPath(args));
      const store = await openLocalStore({
        path: stateFile(config, "agent.db"),
        driver: config.storage.driver,
      });
      const sub = args[0];
      if (sub === "retry") out(`${String(store.unparkAll())} parked items queued for retry`);
      else if (sub === "export") {
        const w = args[1] === undefined ? process.stdout : createWriteStream(args[1]);
        for (const i of store.parkedItems(100000)) {
          w.write(
            JSON.stringify({
              kind: i.kind,
              ts: i.ts,
              rev: i.rev,
              sessionId: i.sessionId,
              error: i.lastError,
              payload: JSON.parse(i.payload) as unknown,
            }) + "\n",
          );
        }
      } else {
        const c = store.outboxCounts();
        out(JSON.stringify(c));
        for (const i of store.parkedItems(100))
          out(`parked ${i.kind} ${new Date(i.ts).toISOString()} ${i.lastError ?? ""}`);
      }
      store.close();
      return 0;
    }
    case "bundle": {
      // Offline stations (spec 0100 FR7): `bundle export <folder>` on the station, `bundle import
      // <folder>` on an agent bound to the same stream that has a network.
      const [sub, dir] = args;
      if ((sub !== "export" && sub !== "import") || dir === undefined || dir.startsWith("--")) {
        out("usage: muonhub-agent bundle <export|import> <folder> [--config path]");
        return 2;
      }
      const config = await loadConfig(configPath(args));
      const store = await openLocalStore({
        path: stateFile(config, "agent.db"),
        driver: config.storage.driver,
      });
      try {
        if (sub === "export") {
          const m = exportBundle(store, dir, { agentVersion: AGENT_VERSION, now: Date.now() });
          out(`bundle written to ${dir}: ${JSON.stringify(m.items)}`);
        } else {
          const streamId = loadBinding(config)?.streamId;
          if (streamId === undefined) {
            out("this agent is not bound to a stream; bind it to the bundle's stream first");
            return 2;
          }
          const r = importBundle(store, dir, { streamId, now: Date.now() });
          out(
            `${String(r.added)} items queued for upload, ${String(r.alreadyThere)} already there`,
          );
        }
        return 0;
      } catch (e) {
        if (e instanceof BundleError) {
          out(`bundle refused: ${e.message}`);
          return 1;
        }
        throw e;
      } finally {
        store.close();
      }
    }
    case "own-storage":
      return runOwnStorage(args, { config: await loadConfig(configPath(args)), print: out });
    case "ports": {
      // Spec 0104 FR4: the serial number to configure as `usb-serial:<number>`.
      const { SerialPort } = await import("serialport");
      const ports = await SerialPort.list();
      if (ports.length === 0) out("no serial ports found");
      for (const p of ports) {
        out(
          `${p.path}\tserial number: ${p.serialNumber ?? "-"}\t${p.manufacturer ?? ""}`.trimEnd(),
        );
      }
      return 0;
    }
    case "import": {
      let parsed;
      try {
        parsed = parseImportArgs(args);
      } catch (e) {
        if (!(e instanceof ImportError)) throw e;
        out(e.message === IMPORT_USAGE ? IMPORT_USAGE : `import refused: ${e.message}`);
        return 2;
      }
      return runImport(parsed, { config: await loadConfig(configPath(args)), print: out });
    }
    default:
      out(
        "usage: muonhub-agent <run|capture|panel-url|status|outbox|bundle|import|own-storage|ports|version> [--config path]",
      );
      return cmd === undefined || cmd === "help" ? 0 : 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) process.exit(code);
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  },
);

// Runs a command against local Firebase emulators (auth, firestore, database) and always stops them after,
// on any operating system:
//   node <repo>/infra/firebase/with-emulators.mjs [NAME=value...] <command> [args...]
// `firebase emulators:exec` leaves its Java emulators running on Windows after the command ends, holding
// their ports for the next run. This starts them, waits for their ports, runs the command with the same
// *_EMULATOR_HOST variables emulators:exec sets, then stops the whole process tree.
// Every run takes free ports of its own through a temporary copy of the configuration, so runs never take each
// other's. On Windows it opens no window: Firebase starts Java without a console, and the `java` that Oracle puts
// on the PATH is a launcher whose child then opens one, so the real Java goes first on the PATH.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = "demo-muonhub";
const only = ["auth", "firestore", "database"];
const HOST = "127.0.0.1";
const windows = process.platform === "win32";

// Leading NAME=value arguments are set in the command's environment, as a POSIX shell would.
const argv = process.argv.slice(2);
const extraEnv = {};
while (argv[0] !== undefined && /^[A-Z_][A-Z0-9_]*=/.test(argv[0])) {
  const [name, ...value] = argv.shift().split("=");
  extraEnv[name] = value.join("=");
}
const [command, ...args] = argv;
if (!command) {
  console.error("usage: node infra/firebase/with-emulators.mjs <command> [args...]");
  process.exit(2);
}

// firebase-tools is a dev dependency of the packages that use the emulators; resolve it from the caller.
function firebaseEntry() {
  for (const from of [process.cwd(), resolve(here, "../../apps/agent")]) {
    try {
      return createRequire(join(from, "package.json")).resolve(
        "firebase-tools/lib/bin/firebase.js",
      );
    } catch {
      // try the next place
    }
  }
  throw new Error("firebase-tools is not installed; run pnpm install");
}

/**
 * Does an emulator answer on this port? An open port is not enough: Firebase opens each one for an
 * instant, to see whether it is free, before its emulator starts.
 */
async function answers(port) {
  try {
    const response = await fetch(`http://${HOST}:${port}/`, { signal: AbortSignal.timeout(2000) });
    await response.arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

function portFree(port) {
  return new Promise((done) => {
    const server = createServer();
    server.once("error", () => done(false));
    server.listen(port, HOST, () => server.close(() => done(true)));
  });
}

/** Free ports, one per name. The search starts at a place of this process, so parallel runs differ. */
async function freePorts(names) {
  const ports = {};
  let port = 20_000 + (process.pid % 1400) * 20;
  for (const name of names) {
    while (!(await portFree(port))) port++;
    ports[name] = port++;
  }
  return ports;
}

/** The Java processes of this run, also those still starting: their command line has its ports (Windows). */
function ownJava() {
  const mine = only.map((name) => `--port ${ports[name]}( |$)`).join("|");
  const { stdout } = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -match '${mine}' } | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  return (stdout ?? "").split(/\s+/).filter((id) => /^\d+$/.test(id));
}

/** The environment of Firebase: on Windows, with the folder of the real Java first on the PATH. */
function withRealJava(env) {
  if (!windows) return env;
  const { stderr } = spawnSync("java", ["-XshowSettings:properties", "-version"], {
    encoding: "utf8",
    windowsHide: true,
  });
  const home = /java\.home = (.+)/.exec(stderr ?? "")?.[1]?.trim();
  if (home === undefined) return env;
  const key = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "Path";
  return { ...env, [key]: join(home, "bin") + delimiter + (env[key] ?? "") };
}

const ports = await freePorts([...only, "websocket", "hub", "logging", "web"]);
const address = (name) => `${HOST}:${ports[name]}`;
const folder = mkdtempSync(join(tmpdir(), "muonhub-emulators-"));
// On any end, an interrupted run included.
process.on("exit", () =>
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
);
cpSync(here, folder, { recursive: true });
const config = join(folder, "firebase.json");
const settings = JSON.parse(readFileSync(config, "utf8"));
settings.emulators = {
  ...settings.emulators,
  auth: { host: HOST, port: ports.auth },
  firestore: { host: HOST, port: ports.firestore, websocketPort: ports.websocket },
  database: { host: HOST, port: ports.database },
  hub: { host: HOST, port: ports.hub },
  logging: { host: HOST, port: ports.logging },
  ui: { enabled: false },
};
writeFileSync(config, JSON.stringify(settings, null, 2));

async function waitForPorts(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (const name of only) {
    while (!(await answers(ports[name]))) {
      if (firebase.exitCode !== null) throw new Error("Firebase ended before its emulators opened");
      if (Date.now() > deadline)
        throw new Error(`the ${name} emulator did not open ${address(name)}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

function stopTree(child) {
  const kill = (pid) =>
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  if (windows) {
    if (child.exitCode === null) kill(child.pid);
    // Firebase may have ended and left its Java behind.
    for (const pid of ownJava()) kill(pid);
  } else {
    // The whole group, also when Firebase ended and left its Java behind.
    try {
      process.kill(-child.pid, "SIGINT");
    } catch {
      // already gone
    }
  }
}

const firebase = spawn(
  process.execPath,
  [
    firebaseEntry(),
    "emulators:start",
    "--only",
    only.join(","),
    "--project",
    project,
    "--config",
    config,
  ],
  {
    cwd: folder,
    stdio: ["ignore", "inherit", "inherit"],
    detached: !windows,
    windowsHide: true,
    env: {
      ...withRealJava(process.env),
      // Settings and temporary files of this run only: the emulators never see a developer's signed-in
      // account, and two runs at once do not write the same hub file (they would leave it broken).
      XDG_CONFIG_HOME: folder,
      TEMP: folder,
      TMP: folder,
      TMPDIR: folder,
      NO_UPDATE_NOTIFIER: "1",
    },
  },
);
const exited = new Promise((done) => firebase.once("exit", done));
const stop = () => stopTree(firebase);
process.on("SIGINT", () => (stop(), process.exit(130)));
process.on("SIGTERM", () => (stop(), process.exit(143)));

let status = 1;
try {
  await waitForPorts(120_000);
  const result = spawnSync(command, args, {
    stdio: "inherit",
    windowsHide: true,
    // pnpm and other .cmd shims need a shell on Windows; quote nothing else (paths may hold spaces).
    shell: windows && !command.endsWith(".exe") && command !== process.execPath,
    env: {
      ...process.env,
      ...extraEnv,
      GCLOUD_PROJECT: project,
      FIREBASE_AUTH_EMULATOR_HOST: address("auth"),
      FIRESTORE_EMULATOR_HOST: address("firestore"),
      FIREBASE_DATABASE_EMULATOR_HOST: address("database"),
      // For a site built or served by the command: the emulators it talks to, and a free port to open on.
      NEXT_PUBLIC_EMULATOR_AUTH_PORT: String(ports.auth),
      NEXT_PUBLIC_EMULATOR_FIRESTORE_PORT: String(ports.firestore),
      NEXT_PUBLIC_EMULATOR_DATABASE_PORT: String(ports.database),
      E2E_WEB_PORT: String(ports.web),
    },
  });
  if (result.error) throw result.error;
  status = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  stop();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15_000))]);
}
process.exit(status);

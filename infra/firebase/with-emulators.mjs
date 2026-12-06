// Runs a command against local Firebase emulators (auth, firestore, database) and always stops them after,
// on any operating system:
//   node <repo>/infra/firebase/with-emulators.mjs [NAME=value...] <command> [args...]
// `firebase emulators:exec` leaves its Java emulators running on Windows after the command ends, holding
// their ports for the next run. This starts them, waits for their ports, runs the command with the same
// *_EMULATOR_HOST variables emulators:exec sets, then stops the whole process tree.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const config = join(here, "firebase.json");
const project = "demo-muonhub";
const only = ["auth", "firestore", "database"];
const emulators = JSON.parse(readFileSync(config, "utf8")).emulators;
const address = (name) => `${emulators[name].host}:${emulators[name].port}`;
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

function portOpen(host, port) {
  return new Promise((done) => {
    const socket = connect({ host, port });
    socket.once("connect", () => done(socket.end() && true));
    socket.once("error", () => done(false));
  });
}

async function waitForPorts(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (const name of only) {
    const { host, port } = emulators[name];
    while (!(await portOpen(host, port))) {
      if (Date.now() > deadline)
        throw new Error(`the ${name} emulator did not open ${host}:${port}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

function stopTree(child) {
  if (child.exitCode !== null) return;
  if (windows) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGINT");
    } catch {
      // already gone
    }
  }
}

for (const name of only) {
  const { host, port } = emulators[name];
  if (await portOpen(host, port)) {
    console.error(`${host}:${port} (${name} emulator) is already in use; stop that process first.`);
    process.exit(1);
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
    stdio: ["ignore", "inherit", "inherit"],
    detached: !windows,
    // An isolated config: the emulators never see a developer's signed-in Firebase account.
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(tmpdir(), "muonhub-emulators-config"),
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
    // pnpm and other .cmd shims need a shell on Windows; quote nothing else (paths may hold spaces).
    shell: windows && !command.endsWith(".exe") && command !== process.execPath,
    env: {
      ...process.env,
      ...extraEnv,
      GCLOUD_PROJECT: project,
      FIREBASE_AUTH_EMULATOR_HOST: address("auth"),
      FIRESTORE_EMULATOR_HOST: address("firestore"),
      FIREBASE_DATABASE_EMULATOR_HOST: address("database"),
    },
  });
  status = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  stop();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 15_000))]);
}
process.exit(status);

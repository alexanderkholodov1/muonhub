// Local development on any operating system: `pnpm dev:local` (from apps/web) starts the Firebase
// emulators (infra/firebase/with-emulators.mjs), seeds the Demo account's data and serves the web app
// on http://localhost:3000 against them.
// Nothing touches a cloud project. Ctrl+C stops both.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EMULATOR_ENV } from "./emulator-env.mjs";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Demo data first: the Demo account gets a station and a MuNRa stream with the last 24 hours, made
// by the virtual detector through the agent's framer, parser and aggregator
// (apps/agent/src/demo-seed.emulator.test.ts). A failure is reported and the site still starts.
const seed = spawnSync(
  "pnpm",
  [
    "--filter",
    "@muonhub/agent",
    "exec",
    "vitest",
    "run",
    "--config",
    "vitest.emulator.config.ts",
    "src/demo-seed.emulator.test.ts",
  ],
  {
    cwd: webDir,
    stdio: "inherit",
    env: { ...process.env, MUONHUB_DEMO_SEED: "1" },
    shell: process.platform === "win32",
  },
);
if (seed.status !== 0) console.error("Demo data was not created; the site starts without it.");
// pnpm is a .cmd shim on Windows and needs a shell.
const result = spawnSync("pnpm", ["dev", "--port", "3000"], {
  cwd: webDir,
  stdio: "inherit",
  env: { ...process.env, ...EMULATOR_ENV },
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);

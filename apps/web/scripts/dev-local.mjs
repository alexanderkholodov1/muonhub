// Local development on any operating system: `pnpm dev:local` (from apps/web) starts the Firebase
// emulators (infra/firebase/with-emulators.mjs) and the web app on http://localhost:3000 against them.
// Nothing touches a cloud project. Ctrl+C stops both.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EMULATOR_ENV } from "./emulator-env.mjs";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// pnpm is a .cmd shim on Windows and needs a shell.
const result = spawnSync("pnpm", ["dev", "--port", "3000"], {
  cwd: webDir,
  stdio: "inherit",
  env: { ...process.env, ...EMULATOR_ENV },
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);

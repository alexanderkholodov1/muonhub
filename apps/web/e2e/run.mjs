// Builds the site for the isolated emulator project and runs the Playwright suite.
// Started by `pnpm e2e` inside infra/firebase/with-emulators.mjs, on any operating system.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EMULATOR_ENV } from "../scripts/emulator-env.mjs";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Always build for this isolated emulator project, never for the demo or production.
const env = { ...process.env, ...EMULATOR_ENV };

for (const args of [
  ["build"],
  ["exec", "playwright", "test", "--config", "e2e/playwright.config.ts"],
]) {
  // pnpm is a .cmd shim on Windows and needs a shell.
  const result = spawnSync("pnpm", args, {
    cwd: webDir,
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

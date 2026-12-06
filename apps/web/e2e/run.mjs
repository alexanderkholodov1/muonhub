// Builds the site for the isolated emulator project and runs the Playwright suite.
// Started by `pnpm e2e` inside infra/firebase/with-emulators.mjs, on any operating system.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Always build for this isolated emulator project, never for the demo or production.
const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-muonhub.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-muonhub",
  NEXT_PUBLIC_FIREBASE_DATABASE_URL: "https://demo-muonhub-default-rtdb.firebaseio.com",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:0:web:demo",
  NEXT_PUBLIC_USE_EMULATORS: "1",
  NEXT_PUBLIC_EMULATOR_HOST: "127.0.0.1",
  NEXT_PUBLIC_AUTH_GOOGLE: "0",
};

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

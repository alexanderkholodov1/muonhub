import { configDefaults, defineConfig } from "vitest/config";

// Emulator suite: only `*.emulator.test.ts`, run by the `test:emulator` script inside the emulators
// (infra/firebase/with-emulators.mjs), so the emulator host variables are set and nothing talks to
// the real muonhub project.
export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.emulator.test.ts"],
    exclude: [...configDefaults.exclude, "**/dist/**"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});

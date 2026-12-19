import { defineConfig } from "vitest/config";

// Software-only validation (spec 0096 FR17): simulates, recovers planted values, writes REPORT.md.
export default defineConfig({
  test: {
    environment: "node",
    include: ["validation/**/*.validation.ts"],
    testTimeout: 600_000,
  },
});

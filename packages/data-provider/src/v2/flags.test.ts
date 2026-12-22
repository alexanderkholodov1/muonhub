/** OPS-14: flags keep their defaults (off) until published; only "true" turns one on. */
import { describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";

describe("feature flags", () => {
  it("are off by default and follow what is published", async () => {
    const store = new MemoryStore();
    const provider = createMemoryProviderV2({ store });
    expect(await provider.getFeatureFlags()).toEqual({
      flags: { proofsOfConcept: false },
      status: "defaults",
    });
    store.flags = { proofsOfConcept: true };
    const published = await provider.getFeatureFlags();
    expect(published.status).toBe("remote");
    expect(published.flags).toEqual({ proofsOfConcept: true });
  });
  it("reads only the exact strings true and false from Remote Config", () => {
    expect(v2.flagValue("true", false)).toBe(true);
    expect(v2.flagValue("false", true)).toBe(false);
    expect(v2.flagValue("1", false)).toBe(false);
    expect(v2.flagValue("", true)).toBe(true);
  });
});

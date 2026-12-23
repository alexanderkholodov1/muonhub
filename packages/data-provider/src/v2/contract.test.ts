import { describe, expect, it } from "vitest";
import { CONTRACT, outcome, type ContractWorld } from "./contract.js";
import { MemoryStore, createMemoryProviderV2 } from "./memory-provider.js";

async function world(): Promise<ContractWorld> {
  const store = new MemoryStore();
  const person = async (name: string) => {
    const provider = createMemoryProviderV2({ store });
    const email = `${name}@example.org`;
    const { uid } = await provider.createAccount(email, "CorrectHorse123!");
    await provider.createUserProfile({
      schemaVersion: 2,
      uid,
      displayName: name,
      username: `${name}01`,
      email,
      createdAt: Date.now() - 1000,
    });
    return { provider, uid };
  };
  return {
    ana: await person("ana"),
    ben: await person("ben"),
    visitor: createMemoryProviderV2({ store }),
    rules: false,
  };
}

describe("behaviour matrix (memory provider, spec 0113)", () => {
  for (const c of CONTRACT.filter((x) => x.rulesOnly === undefined))
    it(`${c.area}: ${c.name}`, async () => {
      const w = await world();
      expect(await outcome(() => c.run(w))).toEqual(c.expected ?? "done");
    });
});

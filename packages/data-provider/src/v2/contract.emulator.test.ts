import { afterAll, beforeAll, expect, it } from "vitest";
import { CONTRACT, outcome, type ContractWorld } from "./contract.js";
import { connect, describeEmu, newActor } from "./emulator-helpers.js";

describeEmu("behaviour matrix (Firebase with its rules, spec 0113)", () => {
  let w: ContractWorld;
  beforeAll(async () => {
    const [ana, ben] = await Promise.all([newActor(), newActor()]);
    w = { ana, ben, visitor: connect(), rules: true };
  });
  afterAll(async () => {
    await Promise.all([w.ana.provider, w.ben.provider, w.visitor].map((p) => p.close()));
  });

  for (const c of CONTRACT)
    it(`${c.area}: ${c.name}`, async () => {
      // Whatever the previous case left: the visitor has no account.
      await w.visitor.signOut();
      expect(await outcome(() => c.run(w))).toEqual(c.withRules ?? c.expected ?? "done");
    });
});

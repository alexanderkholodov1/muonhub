/** Spec 0115: a plan is stored before its data are read, and what is run is what was stored. */
import { describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { EXPLORATORY_TEMPLATE_V2, templateHash } from "@muonhub/seismic";
import { DAY_MS, HOUR_MS } from "../science/data.js";
import {
  canRun,
  listPlans,
  openPlan,
  planSpan,
  readPlanData,
  registerPlan,
  runPlan,
  templateOf,
  type SpanChoice,
} from "./plans.js";

const NOW = Date.UTC(2026, 11, 23, 14, 58);
const PARTICLE = "stream0000000000000001";
const SEISMIC = "stream0000000000000002";
const ask = (choice: SpanChoice, now = NOW) => ({
  particleId: PARTICLE,
  seismicId: SEISMIC,
  choice,
  authorUid: "u1",
  now,
});
/** The memory provider with the server's clock at `at`. */
function world(at = NOW + 1000) {
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store, now: () => at });
  return { store, provider };
}

describe("the plan of a seismic analysis", () => {
  it("covers whole hours; one to come begins after the server has it", () => {
    expect(planSpan({ when: "past", days: 7 }, NOW)).toEqual({
      fromTs: Date.UTC(2026, 11, 16, 14),
      toTs: Date.UTC(2026, 11, 23, 14),
    });
    // At 14:58 the 15:00 hour is too close.
    const next = planSpan({ when: "next", days: 7 }, NOW);
    expect(next.fromTs).toBe(Date.UTC(2026, 11, 23, 16));
    expect(next.toTs - next.fromTs).toBe(7 * DAY_MS);
  });

  it("says whether the data existed, by the server's clock and not the person's", async () => {
    const past = await registerPlan(world().provider, ask({ when: "past", days: 7 }));
    expect(past).toMatchObject({ beforeData: false, registeredAt: NOW + 1000 });
    const next = await registerPlan(world().provider, ask({ when: "next", days: 7 }));
    expect(next.beforeData).toBe(true);
    // A computer whose clock is a day behind asks for a "next" span that has begun already.
    const late = await registerPlan(world().provider, ask({ when: "next", days: 7 }, NOW - DAY_MS));
    expect(late.beforeData).toBe(false);
  });

  it("reads nothing when it cannot be stored", async () => {
    const { provider } = world();
    const read = vi.spyOn(provider, "readMinutes");
    const refused = vi
      .spyOn(provider, "registerSeismicPlan")
      .mockRejectedValue(new dp.DataProviderError("permission-denied"));
    await expect(registerPlan(provider, ask({ when: "past", days: 7 }))).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect(refused).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses its data until its span has ended", async () => {
    const { provider } = world();
    const plan = await registerPlan(provider, ask({ when: "next", days: 7 }));
    const read = vi.spyOn(provider, "readMinutes");
    expect(canRun(plan, plan.toTs - 1)).toBe(false);
    await expect(readPlanData(provider, plan, plan.toTs - 1)).rejects.toThrow("has not ended");
    expect(read).not.toHaveBeenCalled();
    await provider.createAccount("a@example.test", "password123");
    expect((await readPlanData(provider, plan, plan.toTs)).particle).toEqual([]);
  });

  it("runs what was stored, with the streams and span of the plan", async () => {
    const { provider } = world();
    const plan = await registerPlan(provider, ask({ when: "past", days: 7 }));
    const particle: v2.MinuteRecord[] = [];
    const seismic: v2.SampledMinuteRecord[] = [];
    for (let i = 0; i < 7 * 24 * 60; i++) {
      const ts = plan.fromTs + i * 60_000;
      const hour = Math.floor(i / 60);
      particle.push({ ts, sessionId: "s", n: 600 + ((hour * 37) % 23) } as v2.MinuteRecord);
      seismic.push({
        ts,
        sessionId: "s",
        channels: [{ channel: 0, bandRms: 3 + ((hour * 11) % 7), triggers: hour % 3 }],
      } as unknown as v2.SampledMinuteRecord);
    }
    const data = { plan, particle, seismic, timeSources: ["ntp"] };
    const result = runPlan(data);
    expect(result.best).not.toBeNull();
    expect(runPlan(data).familyPValue).toBe(result.familyPValue);
    const changed = structuredClone(plan);
    (changed.frozen.protocol as { alpha: number }).alpha = 0.5;
    expect(() => runPlan({ ...data, plan: changed })).toThrow("changed after it was frozen");
  }, 30_000);

  it("lists the plans of the two streams, and counts the ones that are damaged", async () => {
    const { store, provider } = world();
    const kept = await registerPlan(provider, ask({ when: "past", days: 7 }));
    await registerPlan(provider, { ...ask({ when: "past", days: 14 }), seismicId: "s".repeat(22) });
    const stored = (await provider.listSeismicPlans(PARTICLE)).items.find(
      (p) => p.id === kept.frozen.hash,
    )!;
    const { schemaVersion, streamId, seismicStreamId, protocol, authorUid } = stored;
    const common = { schemaVersion, streamId, seismicStreamId, authorUid };
    // A text with a valid shape whose hash is another, and one that is no protocol at all.
    for (const [id, text] of [
      ["a".repeat(64), protocol.replace('"alpha":0.05', '"alpha":0.5')],
      ["b".repeat(64), "not a plan"],
    ])
      store.plantDoc(`streams/${PARTICLE}/plans/${id!}`, {
        ...common,
        id,
        protocol: text,
        registeredAt: 1,
      });
    const list = await listPlans(provider, PARTICLE, SEISMIC);
    expect(list.plans.map((p) => p.frozen.hash)).toEqual([kept.frozen.hash]);
    expect(list).toMatchObject({ damaged: 2, more: false });
  });

  it("refuses a plan filed under other streams, and names its template", async () => {
    const { provider } = world();
    const plan = await registerPlan(provider, ask({ when: "past", days: 7 }));
    const [stored] = (await provider.listSeismicPlans(PARTICLE)).items;
    expect(() => openPlan({ ...stored!, seismicStreamId: "x".repeat(22) })).toThrow(
      "other streams",
    );
    expect(templateHash(templateOf(plan.frozen.protocol))).toBe(
      templateHash(EXPLORATORY_TEMPLATE_V2),
    );
    expect(plan.toTs - plan.fromTs).toBe(168 * HOUR_MS);
  });
});

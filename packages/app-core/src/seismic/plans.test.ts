/** Spec 0115: a plan is stored before its data are read, and what is run is what was stored. */
import { describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { DAY_MS, HOUR_MS } from "../science/data.js";
import {
  EXPLORATORY_TEMPLATE_V2,
  freezePreRegistration,
  instantiateProtocol,
} from "@muonhub/seismic";
import {
  listPlans,
  withOlder,
  openPlan,
  planSpan,
  readPlanData,
  registerPlan,
  runPlan,
  templateName,
  type SpanChoice,
} from "./plans.js";

const NOW = Date.UTC(2026, 11, 23, 14, 58);
const PARTICLE = "stream0000000000000001";
const SEISMIC = "stream0000000000000002";
const ask = (choice: SpanChoice) => ({
  particleId: PARTICLE,
  seismicId: SEISMIC,
  choice,
  authorUid: "u1",
});
/** A plan stored by any client: the time in its text, the server's, and anything else in the text. */
function record(o: { server?: number; text?: number; change?: object; days?: number }) {
  const { fromTs } = planSpan({ when: "next", days: 7 }, NOW);
  const server = o.server ?? NOW;
  const { canonical, hash } = freezePreRegistration({
    ...instantiateProtocol(EXPLORATORY_TEMPLATE_V2, {
      fromTs,
      toTs: fromTs + (o.days ?? 7) * DAY_MS,
      registeredAt: new Date(o.text ?? server).toISOString(),
      particleStreamId: PARTICLE,
      seismicStreamId: SEISMIC,
    }),
    ...o.change,
  });
  return {
    schemaVersion: 2 as const,
    id: hash,
    streamId: PARTICLE,
    seismicStreamId: SEISMIC,
    protocol: canonical,
    authorUid: "u1",
    registeredAt: server,
  };
}

/** The memory provider with the server's clock at `at`. */
function world(at = NOW) {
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
    expect(past).toMatchObject({ beforeData: false, registeredAt: NOW });
    const next = await registerPlan(world().provider, ask({ when: "next", days: 7 }));
    expect(next.beforeData).toBe(true);
    expect(
      (await runPlan({ plan: past, particle: [], seismic: [], timeSources: [] }, NOW)).result,
    ).toMatchObject({ prospective: false });
    // The database takes minutes up to two ahead of its clock.
    const { fromTs } = next;
    expect(openPlan(record({ server: fromTs - 120_000 })).beforeData).toBe(true);
    expect(openPlan(record({ server: fromTs - 119_000 })).beforeData).toBe(false);
  });

  it("does not open a text that says what is not so", () => {
    expect(() => openPlan(record({ text: NOW - 365 * DAY_MS }))).toThrow("another time");
    for (const change of [
      { statistic: "kendall" },
      { note: "significant" },
      { lags: { minBins: 0, maxBins: 1e12, step: 1 } },
    ])
      expect(() => openPlan(record({ change }))).toThrow("MuonHub's protocols");
    expect(() => openPlan(record({ days: 400 }))).toThrow("longer than a year");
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

  it("refuses its data until its span has ended, by the server's clock", async () => {
    let clock = NOW;
    const provider = dp.createMemoryProviderV2({ now: () => clock });
    await provider.createAccount("a@example.test", "password123");
    const plan = await registerPlan(provider, ask({ when: "next", days: 7 }));
    const read = vi.spyOn(provider, "readMinutes");
    clock = plan.toTs - 1;
    await expect(readPlanData(provider, plan)).rejects.toThrow("has not ended");
    expect(read).not.toHaveBeenCalled();
    clock = plan.toTs;
    expect((await readPlanData(provider, plan)).particle).toEqual([]);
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
    const first = await runPlan(data, NOW);
    expect(first.result.best).not.toBeNull();
    expect(first).toMatchObject({ ranAt: NOW, minutes: { particle: 10_080, seismic: 10_080 } });
    const again = await runPlan(data, NOW + 1);
    expect(again.result.familyPValue).toBe(first.result.familyPValue);
    expect(again.dataHash).toBe(first.dataHash);
    // Minutes that arrive later are other data, and it shows.
    const fewer = await runPlan({ ...data, particle: particle.slice(1) }, NOW);
    expect(fewer.dataHash).not.toBe(first.dataHash);
    const changed = structuredClone(plan);
    (changed.frozen.protocol as { alpha: number }).alpha = 0.5;
    await expect(runPlan({ ...data, plan: changed }, NOW)).rejects.toThrow("after it was frozen");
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
    expect(list).toMatchObject({ damaged: 2, ofParticle: 4, older: null });
  });

  it("reaches every plan of a stream with more than one page, once each", async () => {
    const { store, provider } = world();
    await registerPlan(provider, ask({ when: "past", days: 7 }));
    const [stored] = (await provider.listSeismicPlans(PARTICLE)).items;
    // Same time for all: the pages must not lose nor repeat those of equal time.
    for (let i = 0; i < 230; i++) {
      const id = i.toString(16).padStart(64, "0");
      store.plantDoc(`streams/${PARTICLE}/plans/${id}`, { ...stored!, id, registeredAt: 5 });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await provider.listSeismicPlans(PARTICLE, { cursor });
      seen.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toHaveLength(231);
    expect(new Set(seen).size).toBe(231);
    const first = await listPlans(provider, PARTICLE, SEISMIC);
    const both = withOlder(first, await listPlans(provider, PARTICLE, SEISMIC, first.older));
    expect(both).toMatchObject({ ofParticle: 200 });
    expect(both.older).not.toBeNull();
  });

  it("refuses a plan filed under other streams, and names its template", async () => {
    const { provider } = world();
    const plan = await registerPlan(provider, ask({ when: "past", days: 7 }));
    const [stored] = (await provider.listSeismicPlans(PARTICLE)).items;
    expect(() => openPlan({ ...stored!, seismicStreamId: "x".repeat(22) })).toThrow(
      "other streams",
    );
    expect(templateName(plan.frozen.protocol)).toBe("exploratory-v2");
    expect(templateName({ ...plan.frozen.protocol, alpha: 0.5 })).toBeNull();
    expect(plan.toTs - plan.fromTs).toBe(168 * HOUR_MS);
  });
});

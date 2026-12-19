import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { createMemoryProviderV2 } from "./memory-provider.js";
import { createSampledApi } from "./sampled.js";

const STREAM = "sSeisA1b2C3d4E5f6G7h8J9";
const T = Date.UTC(2026, 11, 19, 12, 0);
const recipe = { id: "seismic-minute-features" as const, version: 1 };

function minute(ts: number, session = "sess-1"): v2.SampledMinuteRecord {
  return {
    schemaVersion: 2,
    ts,
    sessionId: session,
    recipe,
    rateHz: 100,
    unit: "count",
    channels: [
      {
        channel: 0,
        samples: 6000,
        mean: 3,
        rms: 1,
        peak: 2,
        min: 1,
        max: 5,
        bandRms: 0.5,
        triggers: 0,
        warmup: false,
      },
    ],
  };
}

function event(onsetTs: number, channel = 0): v2.SeismicEvent {
  return {
    schemaVersion: 2,
    sessionId: "sess-1",
    recipe,
    channel,
    onsetTs,
    endTs: onsetTs + 500,
    durationMs: 500,
    peak: 9,
    maxRatio: 4.4,
    truncated: false,
  };
}

async function signedIn() {
  const p = createMemoryProviderV2();
  await p.createAccount("seis@example.org", "correct-horse-1");
  return p;
}

describe("sampled-stream data (memory provider)", () => {
  it("writes minutes once, reports existing keys with their session and pages reads", async () => {
    const p = await signedIn();
    const records = Array.from({ length: 7 }, (_, i) => minute(T + i * 60_000));
    expect(await p.writeSampledMinutes(STREAM, records)).toMatchObject({
      written: 7,
      alreadyExisted: [],
    });
    const again = await p.writeSampledMinutes(STREAM, [records[1] as v2.SampledMinuteRecord]);
    expect(again).toMatchObject({
      written: 0,
      alreadyExisted: [T + 60_000],
      existing: [{ ts: T + 60_000, sessionId: "sess-1" }],
    });
    const first = await p.readSampledMinutes(STREAM, { fromTs: T, toTs: T + 7 * 60_000, limit: 4 });
    expect(first.items.map((m) => m.ts)).toEqual([0, 1, 2, 3].map((i) => T + i * 60_000));
    const second = await p.readSampledMinutes(STREAM, {
      fromTs: T,
      toTs: T + 7 * 60_000,
      limit: 4,
      cursor: first.nextCursor,
    });
    expect(second.items).toHaveLength(3);
    expect(second.nextCursor).toBeNull();
  });

  it("validates before writing and refuses duplicates in one call", async () => {
    const p = await signedIn();
    await expect(
      p.writeSampledMinutes(STREAM, [{ ...minute(T), ts: T + 1 }]),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(p.writeSampledMinutes(STREAM, [minute(T), minute(T)])).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(p.writeSampledMinutes("bad id", [minute(T)])).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect(await p.writeSampledMinutes(STREAM, [])).toMatchObject({ written: 0 });
  });

  it("requires a signed-in user", async () => {
    const p = createMemoryProviderV2();
    await expect(p.writeSampledMinutes(STREAM, [minute(T)])).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("writes and reads catalogue events by onset, with a cursor", async () => {
    const p = await signedIn();
    const events = [event(T + 1500), event(T + 1500, 2), event(T + 90_000)];
    expect(await p.writeSeismicEvents(STREAM, events)).toMatchObject({ written: 3 });
    expect((await p.writeSeismicEvents(STREAM, [event(T + 1500)])).alreadyExisted).toEqual([
      T + 1500,
    ]);
    const page = await p.readSeismicEvents(STREAM, { fromTs: T, toTs: T + 60_000, limit: 1 });
    expect(page.items).toEqual([events[0]]);
    const rest = await p.readSeismicEvents(STREAM, {
      fromTs: T,
      toTs: T + 60_000,
      cursor: page.nextCursor,
    });
    expect(rest.items).toEqual([events[1]]);
    await expect(
      p.readSeismicEvents(STREAM, { fromTs: T, toTs: T + 1, cursor: "x" }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      p.writeSeismicEvents(STREAM, [{ ...event(T), durationMs: 1 }]),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("quarantines stored entries that fail validation and restores sparse channel arrays", async () => {
    const stored = new Map<string, unknown>([
      [String(T), { ...minute(T), channels: { 0: minute(T).channels[0] } }],
      [String(T + 60_000), { broken: true }],
      [String(T + 120_000), minute(T + 180_000)],
    ]);
    const api = createSampledApi({
      guard: (op) => op(),
      readExisting: async () => new Map(),
      writeEntries: async () => undefined,
      readRange: async () => [...stored.entries()],
    });
    const page = await api.readSampledMinutes(STREAM, { fromTs: T, toTs: T + 600_000 });
    expect(page.items.map((m) => m.ts)).toEqual([T]);
    expect(page.quarantine.count).toBe(2);
    const ev = await createSampledApi({
      guard: (op) => op(),
      readExisting: async () => new Map(),
      writeEntries: async () => undefined,
      readRange: async () => [[`${T + 5}c1`, event(T + 5, 0)]],
    }).readSeismicEvents(STREAM, { fromTs: T, toTs: T + 60_000 });
    expect(ev.quarantine.count).toBe(1);
  });
});

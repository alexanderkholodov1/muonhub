/** The outbox when the server refuses a session (spec 0087 FR10): one bad session stops no other. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { memoryLogger } from "../log.js";
import { Reporter } from "../reporter.js";
import { EVENTS_KEPT, openLocalStore } from "../store/sqlite.js";
import type { LocalStore } from "../store/types.js";
import type { AuthManager } from "./auth.js";
import { Uploader } from "./uploader.js";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c();
});
async function openStore(): Promise<LocalStore> {
  const dir = mkdtempSync(join(tmpdir(), "mh-up-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const store = await openLocalStore({ path: join(dir, "agent.db") });
  cleanups.push(() => store.close());
  return store;
}

const STREAM = "abcdefghijklmnopqrst";
const end = JSON.stringify({
  endedAt: 120_000,
  endReason: "stop",
  counters: { completeMinutes: 2, discardedPartialMinutes: 0 },
});

async function setup(sessions: Set<string>) {
  const store = await openStore();
  let now = 1000;
  const ended: string[] = [];
  const provider = {
    endSession: async (_stream: string, id: string) => {
      if (!sessions.has(id)) throw new dp.DataProviderError("not-found");
      ended.push(id);
    },
  } as unknown as dp.DataProviderV2;
  const auth = {
    isSignedIn: () => true,
    validate: async () => "valid",
    onChange: () => () => undefined,
  } as unknown as AuthManager;
  const uploader = new Uploader({
    store,
    provider,
    auth,
    reporter: new Reporter(memoryLogger(), () => now),
    streamId: STREAM,
    now: () => now,
    random: () => 1,
  });
  const add = (kind: "session-start" | "session-end", sessionId: string, ts: number): void => {
    store.enqueue({ streamId: STREAM, kind, ts, rev: 0, sessionId, payload: end });
  };
  return { store, uploader, ended, add, tick: (ms: number) => (now += ms) };
}

describe("a session the server does not have", () => {
  it("whose start was rejected: its end is set aside and the next sessions go on", async () => {
    const t = await setup(new Set(["good"]));
    t.add("session-end", "bad", 1);
    t.add("session-end", "good", 2);
    await t.uploader.flushOnce();
    expect(t.ended).toEqual(["good"]);
    expect(t.store.parkedItems(10).map((i) => i.sessionId)).toEqual(["bad"]);
  });

  it("whose start still waits: only its own end waits, and it lands once the start does", async () => {
    const known = new Set(["good"]);
    const t = await setup(known);
    t.add("session-start", "late", 1);
    const start = t.store.pendingItems("session-start", 1e9, 1)[0]!;
    t.store.markRetry([start.id], "transient: unavailable", 1e9);
    t.add("session-end", "late", 1);
    t.add("session-end", "good", 2);
    await t.uploader.flushOnce();
    expect(t.ended).toEqual(["good"]);
    expect(t.store.parkedItems(10)).toEqual([]);
    known.add("late");
    t.tick(60_000);
    await t.uploader.flushOnce();
    expect(t.ended).toEqual(["good", "late"]);
  });
});

describe("a batch with one unreadable minute", () => {
  it("keeps why it was set aside when the network then fails", async () => {
    const store = await openStore();
    const provider = {
      writeMinutes: () => Promise.reject(new dp.DataProviderError("unavailable")),
    } as unknown as dp.DataProviderV2;
    const auth = {
      isSignedIn: () => true,
      validate: async () => "valid",
      onChange: () => () => undefined,
    } as unknown as AuthManager;
    const uploader = new Uploader({
      store,
      provider,
      auth,
      reporter: new Reporter(memoryLogger(), () => 1000),
      streamId: STREAM,
      now: () => 1000,
    });
    const good = { schemaVersion: 2, ts: 120_000, sessionId: "s", n: 0, liveSource: "nominal" };
    for (const [ts, payload] of [
      [60_000, "{}"],
      [120_000, JSON.stringify(good)],
    ] as const)
      store.enqueue({ streamId: STREAM, kind: "minute", ts, rev: 0, sessionId: "s", payload });
    await uploader.flushOnce();
    expect(store.parkedItems(10).map((i) => i.lastError)).toEqual([
      expect.stringContaining("failed validation"),
    ]);
    expect(store.pendingItems("minute", 1e9, 10).map((i) => i.ts)).toEqual([120_000]);
  });
});

describe("the event log", () => {
  it("keeps the newest events only", async () => {
    const store = await openStore();
    store.transaction(() => {
      for (let i = 0; i <= EVENTS_KEPT + 1000; i++) store.logEvent("info", "x", "m", undefined, i);
    });
    const kept = store.recentEvents(1e6);
    expect(kept.length).toBeLessThanOrEqual(EVENTS_KEPT + 500);
    expect(kept[0]!.at).toBe(EVENTS_KEPT + 1000);
  });
});

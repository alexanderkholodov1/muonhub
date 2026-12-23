import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { combineHours, plannedMuograph } from "@muonhub/muography";
import { v2 } from "@muonhub/shared";
import { simulateMuograph } from "@muonhub/simulator";
import { attachMuography } from "./attach.js";
import { createHitParser, DeviceClock } from "./hit-parser.js";
import { flushMuography, memoryOutbox, sqliteOutbox } from "./outbox.js";
import { MuographyProcessor } from "./processor.js";

const START = Date.UTC(2026, 0, 1, 10, 0, 30);
const MIN = 60_000;

describe("multichannel hit lines", () => {
  it("parses the assumed format, skips headers, flags malformed lines", () => {
    const parse = createHitParser(v2.MUOGRAPH_ASSUMED);
    expect(parse("# deviceTimeUs channel adc")).toEqual({ kind: "header" });
    expect(parse("123\t7\t400")).toEqual({
      kind: "hit",
      hit: { tickUs: 123, channel: 7, amplitude: 400 },
    });
    expect(parse("123 25 400").kind).toBe("malformed");
    expect(parse("-5 2 400").kind).toBe("malformed");
    expect(parse("5 2 x").kind).toBe("malformed");
    expect(parse("   ").kind).toBe("malformed");
    expect(() => createHitParser(v2.MUNRA)).toThrow(/channel/);
  });

  it("unwraps a 32-bit microsecond clock and counts backward steps and resyncs", () => {
    const c = new DeviceClock(32);
    const a = c.map(2 ** 32 - 1000, 1000);
    const b = c.map(500, 1001.5);
    expect(b.deviceUs - a.deviceUs).toBe(1500);
    expect(b.epochMs).toBeCloseTo(1001.5, 9);
    c.map(400, 1001.6);
    expect(c.anomalies).toBe(1);
    c.map(10_000_000_000 % 2 ** 32, 1_000_000);
    expect(c.anomalies).toBe(2);
    c.reset();
    expect(c.map(5, 7).epochMs).toBe(7);
    // Printed after the rollover, measured before it; and a millisecond clock rolls over in ms.
    const d = new DeviceClock(32);
    const first = d.map(2 ** 32 - 10, 0).deviceUs;
    d.map(5, 0);
    expect(d.map(2 ** 32 - 3, 0).deviceUs - first).toBe(7);
    expect(d.map(9, 0).deviceUs - first).toBe(19);
    const ms = new DeviceClock(32, 2000, 1000);
    const before = ms.map((2 ** 32 - 1) * 1000, 0);
    expect(ms.map(1000, 2).deviceUs - before.deviceUs).toBe(2000);
    expect(ms.anomalies).toBe(0);
  });
});

describe("muography lane (spec 0096 FR15)", () => {
  it("virtual muograph lines → hourly documents whose tracks match the planted tracks", async () => {
    // 20 minutes across 11:00 (with partial first and last minutes) split into two hour documents
    // at a sixth of the cost of two full hours.
    const start = Date.UTC(2026, 0, 1, 10, 50, 30);
    const sim = simulateMuograph({
      seed: 4,
      startMs: start,
      durationS: 20 * 60,
      keepTruthTracks: true,
    });
    const outbox = memoryOutbox();
    const p = new MuographyProcessor({
      deviceType: v2.MUOGRAPH_ASSUMED,
      geometry: plannedMuograph(),
      streamId: "abcdefghijklmnopqrst",
      agentVersion: "test",
      synthetic: true,
      outbox,
      provider: null,
      now: () => start + 3 * 3600_000,
    });
    p.line("# deviceTimeUs channel adc", start, "s1");
    p.line("12 x", start, "s1");
    for (const l of sim.lines) p.line(l.text, l.hostMs, "s1");
    p.end();
    const hours = outbox.pending(10);
    expect(hours.map((h) => h.hourStart)).toEqual([
      Date.UTC(2026, 0, 1, 10),
      Date.UTC(2026, 0, 1, 11),
    ]);
    // First (10:50, partial) and last (11:10, partial) minutes discarded: 10:51–11:09 remain.
    const minutes = hours.reduce((s, h) => s + h.completeMinutes, 0);
    expect(minutes).toBe(19);
    expect(hours[0]!.quality.malformedLines).toBe(1);
    expect(hours.every((h) => h.synthetic === true && h.liveSource === "nominal")).toBe(true);
    const first = Math.floor(start / MIN) * MIN + MIN;
    const last = first + minutes * MIN;
    const planted = sim.truth.tracks!.filter((t) => {
      const e = start + t.tUs / 1000;
      return e >= first && e < last;
    }).length;
    const tracks = hours.reduce((s, h) => s + h.counts.reduce((a, b) => a + b, 0), 0);
    expect(Math.abs(tracks - planted)).toBeLessThanOrEqual(2);
    expect(p.status()).toMatchObject({ completeMinutes: 19, pendingHours: 2 });
  });

  it("a silence splits the minutes; a session change closes the hour", () => {
    const outbox = memoryOutbox();
    const p = new MuographyProcessor({
      deviceType: v2.MUOGRAPH_ASSUMED,
      geometry: plannedMuograph(),
      streamId: "abcdefghijklmnopqrst",
      agentVersion: "test",
      synthetic: false,
      outbox,
      provider: null,
      now: () => START,
    });
    const t0 = Date.UTC(2026, 0, 1, 10);
    for (let s = 0; s < 300; s++) p.line(`${s * 1_000_000}\t0\t400`, t0 + s * 1000, "a");
    // 60 s of silence, then more hits.
    for (let s = 360; s < 600; s++) p.line(`${s * 1_000_000}\t0\t400`, t0 + s * 1000, "a");
    p.line("1\t0\t400", t0 + 601_000, "b");
    p.line(null as unknown as string, t0, null);
    const h = outbox.pending(5);
    expect(h).toHaveLength(1);
    // Minutes 1–3 and 7–8 are complete; 0, 4 (before the silence), 6 (after) and 9 are not.
    expect(h[0]!.completeMinutes).toBe(5);
    expect(p.accumulator.discardedMinutes).toBeGreaterThanOrEqual(3);
  });

  it("hits out of order keep their minute; the hour states the telescope as mounted", () => {
    const geometry = plannedMuograph({ zenithDeg: 75, azimuthDeg: 120 });
    const run = (swap: boolean) => {
      const outbox = memoryOutbox();
      const p = new MuographyProcessor({
        deviceType: v2.MUOGRAPH_ASSUMED,
        geometry,
        streamId: "abcdefghijklmnopqrst",
        agentVersion: "test",
        synthetic: true,
        outbox,
        provider: null,
        now: () => START,
      });
      const sim = simulateMuograph({ seed: 3, startMs: START, durationS: 300, geometry });
      const lines = [...sim.lines];
      if (swap)
        for (let i = 100; i + 1 < lines.length; i += 40)
          [lines[i], lines[i + 1]] = [lines[i + 1]!, lines[i]!];
      for (const l of lines) p.line(l.text, l.hostMs, "s1");
      p.end();
      return outbox.pending(5);
    };
    const [a, b] = [run(false), run(true)];
    expect(b.map((h) => h.completeMinutes)).toEqual([4]);
    expect(b[0]!.counts).toEqual(a[0]!.counts);
    expect(b[0]!.quality.clockAnomalies).toBeGreaterThan(0);
    expect(combineHours(b).groups[0]?.geometry).toEqual(geometry);
  });

  it("refuses a telescope with other channels than the device", () => {
    const g = plannedMuograph();
    expect(
      () =>
        new MuographyProcessor({
          deviceType: v2.MUOGRAPH_ASSUMED,
          geometry: { ...g, channelMap: g.channelMap.slice(1) },
          streamId: "abcdefghijklmnopqrst",
          agentVersion: "test",
          synthetic: false,
          outbox: memoryOutbox(),
          provider: null,
          now: () => START,
        }),
    ).toThrow(/assigns 19 channels/);
  });

  it("outbox flush: confirmed and already-existing documents leave; errors stay", async () => {
    const provider = dp.createMemoryProviderV2({ store: new dp.MemoryStore() });
    const sim = simulateMuograph({
      seed: 1,
      startMs: Date.UTC(2026, 0, 1, 10, 0, 0),
      durationS: 1800,
    });
    const outbox = memoryOutbox();
    const p = new MuographyProcessor({
      deviceType: v2.MUOGRAPH_ASSUMED,
      geometry: plannedMuograph(),
      streamId: "abcdefghijklmnopqrst",
      agentVersion: "test",
      synthetic: true,
      outbox,
      provider,
      now: () => Date.UTC(2026, 0, 1, 11),
    });
    for (const l of sim.lines) p.line(l.text, l.hostMs, "s1");
    p.end();
    expect(outbox.pendingCount()).toBe(1);
    const doc = outbox.pending(1)[0]!;
    expect(await p.flush()).toBe(1);
    outbox.enqueue(doc);
    expect(await flushMuography(outbox, provider, () => undefined)).toBe(1);
    const errors: unknown[] = [];
    outbox.enqueue(doc);
    const failing = { putMuographyHour: () => Promise.reject(new Error("offline")) };
    expect(await flushMuography(outbox, failing, (e) => errors.push(e))).toBe(0);
    expect(outbox.pendingCount()).toBe(1);
    expect(errors).toHaveLength(1);
    const page = await provider.listMuographyHours("abcdefghijklmnopqrst", 0, Date.UTC(2027, 0, 1));
    expect(page.items).toHaveLength(1);
  });

  it("SQLite outbox persists and deduplicates", async () => {
    const dir = mkdtempSync(join(tmpdir(), "muonhub-muography-"));
    try {
      const sim = simulateMuograph({
        seed: 2,
        startMs: Date.UTC(2026, 0, 1, 10, 0, 0),
        durationS: 600,
      });
      const mem = memoryOutbox();
      const p = new MuographyProcessor({
        deviceType: v2.MUOGRAPH_ASSUMED,
        geometry: plannedMuograph(),
        streamId: "abcdefghijklmnopqrst",
        agentVersion: "t",
        synthetic: true,
        outbox: mem,
        provider: null,
        now: () => Date.UTC(2026, 0, 1, 11),
      });
      for (const l of sim.lines) p.line(l.text, l.hostMs, "s1");
      p.end();
      const doc = mem.pending(1)[0]!;
      const box = await sqliteOutbox(join(dir, "m.db"));
      box.enqueue(doc);
      box.enqueue(doc);
      expect(box.pendingCount()).toBe(1);
      expect(box.pending(5)[0]).toEqual(doc);
      box.markSent(v2.muographyHourId(doc));
      expect(box.pendingCount()).toBe(0);
      box.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("attaches to an agent: raw lines in, status out, flush on finish", async () => {
    let listener: ((l: { text: string; hostTs: number }) => void) | null = null;
    const status = new Map<string, () => unknown>();
    let finish!: () => void;
    const agent = {
      onRawLine: (fn: (l: { text: string; hostTs: number }) => void) => (
        (listener = fn),
        () => (listener = null)
      ),
      registerStatus: (n: string, fn: () => unknown) => void status.set(n, fn),
      pipeline: { activeSession: { id: "s1" } },
      finished: new Promise<void>((r) => (finish = r)),
      reporter: { report: () => undefined },
    };
    const outbox = memoryOutbox();
    const { stop } = attachMuography(agent as never, {
      deviceType: v2.MUOGRAPH_ASSUMED,
      geometry: plannedMuograph(),
      streamId: "abcdefghijklmnopqrst",
      agentVersion: "t",
      synthetic: true,
      outbox,
      provider: null,
    });
    listener!({ text: "1\t0\t400", hostTs: START });
    await Promise.resolve();
    expect(status.get("muography")!()).toMatchObject({ hits: 1 });
    finish();
    await stop();
    expect(listener).toBeNull();
  });
});

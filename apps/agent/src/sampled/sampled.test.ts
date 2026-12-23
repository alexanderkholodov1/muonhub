import { describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { computeFrameFeatures, verifyFeatures, type MinuteFeatures } from "@muonhub/seismic";
import { v2 } from "@muonhub/shared";
import { createVirtualSeismometer, type SeismometerConfig } from "@muonhub/simulator";
import { openNodeSqlite } from "../store/sqlite.js";
import { createFrameParser } from "./frames.js";
import { SampledIngest } from "./ingest.js";
import { recoverSampledSessions } from "./recovery.js";
import { runSampled } from "./runner.js";
import { SampledStore } from "./store.js";
import { SampledUploader } from "./uploader.js";

const T0 = Date.UTC(2026, 11, 19, 10, 0, 0);
const STREAM = "sSeismicStreamAbCdEf12";
const SESSION = "sessSeismicAbCdEf123456";

const CONFIG: SeismometerConfig = {
  seed: 11,
  startMs: T0,
  durationS: 480,
  events: [
    { atMs: T0 + 150_000, amplitude: 60 },
    { atMs: T0 + 350_000, amplitude: 80 },
  ],
  gaps: [{ fromMs: T0 + 200_000, toMs: T0 + 215_000 }],
  tiltStep: { atMs: T0 + 400_000, channel: 1, counts: 200 },
  // The 32-bit device counter wraps 100 s into the run.
  deviceStartMs: 2 ** 32 - 100_000,
};

let extra = 0;

async function setup(withProvider: boolean, startedAt = T0 + 480_000) {
  const store = new SampledStore(await openNodeSqlite(":memory:"), () => T0);
  const provider = dp.createMemoryProviderV2();
  if (withProvider) await provider.createAccount("seis@example.org", "correct-horse-1");
  const ingest = new SampledIngest({
    store,
    deviceType: v2.SEISMOMETER_GENERIC,
    streamId: STREAM,
    sessionId: SESSION,
    newSessionId: () => `${SESSION}_${++extra}`,
    agentVersion: "test",
    timeProvenance: { source: "gps", offsetMs: 0, measuredAt: T0 },
    synthetic: true,
    now: () => startedAt,
  });
  return { store, provider, ingest };
}

describe("sampled-stream ingest in the agent", () => {
  it("keeps samples locally, emits complete minutes only, explains gaps and finds the planted events", async () => {
    const { store, provider, ingest } = await setup(true);
    const uploader = new SampledUploader({ store, provider, streamId: STREAM, now: () => T0 });
    const report = await runSampled({
      // One line per read, so each line carries its own reception time.
      source: createVirtualSeismometer({ config: CONFIG, chunkMs: 10 }),
      ingest,
      store,
      uploader,
      now: () => T0,
    });

    // Raw samples: every delivered frame, immutable.
    expect(store.sampleCount()).toBe(48_000 - 1500);
    expect(ingest.counters.frames).toBe(46_500);
    expect(() =>
      (store as unknown as { db: { exec(s: string): void } }).db.exec(
        "UPDATE sample_blocks SET n = 0",
      ),
    ).toThrow(/immutable/);

    // Complete minutes 0,1,2 and 4–7; minute 3 holds the gap and is discarded with its reason.
    const minutes = store.minutes(STREAM);
    expect(minutes.map((m) => (m.ts - T0) / 60_000)).toEqual([0, 1, 2, 4, 5, 6, 7]);
    expect(minutes[0]?.channels[0]?.warmup).toBe(true);
    expect(minutes[0]?.channels[0]).not.toHaveProperty("bandRms");
    expect(minutes[3]?.channels[0]?.warmup).toBe(true); // 215 s + 40 s warm-up overlaps minute 4
    expect(new Set(store.discards(SESSION).map((d) => `${d.ts - T0}:${d.reason}`))).toEqual(
      new Set(["180000:gap"]),
    );
    expect(store.gaps(SESSION)).toEqual([
      { fromTs: T0 + 199_990, toTs: T0 + 215_000, cause: "gap" },
    ]);

    // Every planted event, onset within 0.5 s, on its minute.
    const events = store.events(STREAM).filter((e) => e.channel === 0);
    expect(events).toHaveLength(2);
    expect(Math.abs((events[0]?.onsetTs ?? 0) - (T0 + 150_000))).toBeLessThanOrEqual(500);
    expect(Math.abs((events[1]?.onsetTs ?? 0) - (T0 + 350_000))).toBeLessThanOrEqual(500);
    expect(minutes.find((m) => m.ts === T0 + 120_000)?.channels[0]?.triggers).toBe(1);
    expect(report).toMatchObject({ minutes: 7, gaps: 1, invalid: [] });

    // The tilt step shows in the horizontal channel's mean.
    const n = (ts: number) => minutes.find((m) => m.ts === T0 + ts)?.channels[1]?.mean ?? 0;
    expect(n(420_000) - n(300_000)).toBeGreaterThan(150);

    // Uploaded through the outbox: session, minutes, events, end.
    const page = await provider.readSampledMinutes(STREAM, { fromTs: T0, toTs: T0 + 480_000 });
    expect(page.items).toEqual(minutes);
    const cloudEvents = await provider.readSeismicEvents(STREAM, {
      fromTs: T0,
      toTs: T0 + 480_000,
    });
    expect(cloudEvents.items).toHaveLength(store.events(STREAM).length);
    const session = await provider.getSession(STREAM, SESSION);
    expect(session).toMatchObject({ endReason: "stop", counters: { completeMinutes: 7 } });
    expect(store.outboxCounts()).toMatchObject({ pending: 0, parked: 0 });

    // Recomputing from the local samples reproduces the stored features (M5 validation).
    const blocks = store.blocks(SESSION);
    const times: number[] = [];
    const frames: number[][] = [];
    for (const b of blocks) {
      for (let i = 0; i < b.times.length; i++) {
        times.push(b.times[i] as number);
        frames.push(Array.from(b.values.subarray(i * b.channels, (i + 1) * b.channels)));
      }
    }
    const recomputed = computeFrameFeatures(times, frames, [0, 1, 2], 100);
    const verdict = verifyFeatures(
      minutes.map((m) => ({ ts: m.ts, channels: m.channels })) as MinuteFeatures[],
      recomputed.minutes,
    );
    expect(verdict).toMatchObject({ ok: true, compared: 7 });

    // Retention removes raw blocks only.
    expect(store.pruneSamples(T0 + 120_000)).toBeGreaterThan(0);
    expect(store.minutes(STREAM)).toHaveLength(7);
    store.close();
  });

  it("stays local and retries when the upload fails transiently; parks a conflict", async () => {
    const { store, ingest } = await setup(false);
    const short: SeismometerConfig = { seed: 2, startMs: T0, durationS: 130 };
    let now = T0;
    const offline = {
      startSession: () => Promise.reject(new dp.DataProviderError("unavailable")),
      endSession: () => Promise.reject(new dp.DataProviderError("unavailable")),
      writeSampledMinutes: () => Promise.reject(new dp.DataProviderError("unavailable")),
      writeSeismicEvents: () => Promise.reject(new dp.DataProviderError("unavailable")),
    };
    const uploader = new SampledUploader({
      store,
      provider: offline,
      streamId: STREAM,
      now: () => now,
    });
    await runSampled({
      source: createVirtualSeismometer({ config: short }),
      ingest,
      store,
      uploader,
    });
    // Reads of 100 ms: the session anchor is the first read's reception time, so the frames sit
    // ~90 ms late and the first and last minutes are partial — only minute 1 is complete.
    expect(store.minutes(STREAM).map((m) => m.ts)).toEqual([T0 + 60_000]);
    expect(store.outboxCounts().pending).toBeGreaterThan(0);

    // Back online, but another session already wrote minute 0: that minute is parked, not lost.
    now += 10 * 60_000;
    const { provider } = await setup(true);
    await provider.writeSampledMinutes(STREAM, [
      { ...(store.minutes(STREAM)[0] as v2.SampledMinuteRecord), sessionId: "other" },
    ]);
    const online = new SampledUploader({ store, provider, streamId: STREAM, now: () => now });
    const r = await online.flushOnce();
    expect(r.parked).toBe(1);
    expect(store.outboxCounts()).toMatchObject({ pending: 0, parked: 1 });
    store.close();
  });

  /** Feeds `seconds` of 100 Hz frames whose counter is `ticks(i)`, one line per 10 ms read. */
  function feed(
    ingest: SampledIngest,
    seconds: number,
    ticks: (i: number) => number,
    o: { hz?: number; host?: (i: number) => number } = {},
  ): void {
    const hz = o.hz ?? 100;
    const enc = new TextEncoder();
    for (let i = 0; i < seconds * hz; i++) {
      const host = o.host?.(i) ?? T0 + (i * 1000) / hz;
      ingest.push(enc.encode(`${ticks(i)} ${Math.round(9 * Math.sin(i))} 1 2\n`), host);
    }
  }
  const minutesOf = (store: SampledStore): number[] =>
    store.minutes(STREAM).map((m) => (m.ts - T0) / 60_000);

  it.each([500_000, 30 * 86_400_000])(
    "a restart of the device (counter at %d) starts a session; no minute lands at a wrong time",
    async (before) => {
      const { store, ingest } = await setup(false);
      // Restart at 3.5 min.
      feed(ingest, 360, (i) => (i < 21_000 ? before + i * 10 : (i - 21_000) * 10));
      const r = ingest.finish("stop");
      expect(r).toMatchObject({ sessions: 2, invalid: [] });
      expect(minutesOf(store)).toEqual([0, 1, 2, 4, 5]);
    },
  );

  it.each([4_260_000_000, 5e9, 3])(
    "one garbled counter (%d) costs its minute, not the time of the rest",
    async (bad) => {
      const { store, ingest } = await setup(false);
      feed(ingest, 360, (i) => (i === 18_300 ? bad : 1000 + i * 10));
      expect(ingest.counters.malformedLines).toBe(1);
      expect(ingest.finish("stop").sessions).toBe(1);
      expect(minutesOf(store)).toEqual([0, 1, 2, 4, 5]);
    },
  );

  it("follows the host's clock when it is set, and survives a read that stalls", async () => {
    const { store, ingest } = await setup(false);
    const hour = 3_600_000;
    feed(ingest, 300, (i) => i * 10, { host: (i) => T0 + i * 10 + (i >= 12_000 ? hour : 0) });
    expect(ingest.finish("stop").sessions).toBe(2);
    expect(minutesOf(store).every((m) => m <= 1 || m >= 62)).toBe(true);

    const slow = await setup(false);
    // 5 s without reads at 130 s, then everything that waited arrives at once.
    feed(slow.ingest, 300, (i) => i * 10, {
      host: (i) => (i >= 13_000 && i < 13_500 ? T0 + 135_000 : T0 + i * 10),
    });
    expect(slow.ingest.finish("stop").sessions).toBe(1);
    expect(minutesOf(slow.store)).toEqual([0, 1, 2, 3, 4]);
  });

  it("a microsecond counter rolls over in its own unit", async () => {
    const type = structuredClone(v2.SEISMOMETER_GENERIC);
    if (type.parser.kind !== "columns") throw new Error("columns");
    type.parser.fields = type.parser.fields.map((f) =>
      f.quantity === "deviceTime" ? { ...f, unit: "us" } : f,
    );
    const store = new SampledStore(await openNodeSqlite(":memory:"), () => T0);
    const ingest = new SampledIngest({
      store,
      deviceType: type,
      streamId: STREAM,
      sessionId: SESSION,
      newSessionId: () => "other",
      agentVersion: "test",
      timeProvenance: { source: "none", offsetMs: 0, measuredAt: T0 },
      synthetic: true,
      now: () => T0,
    });
    feed(ingest, 240, (i) => (2 ** 32 - 100_000_000 + i * 10_000) % 2 ** 32);
    expect(ingest.finish("stop").sessions).toBe(1);
    expect(minutesOf(store)).toEqual([0, 1, 2, 3]);
  });

  it("a device of another rate: every minute counted once, one gap, and its real rate", async () => {
    const { store, ingest } = await setup(false);
    feed(ingest, 120, (i) => i * 20, { hz: 50 });
    const r = ingest.finish("stop");
    expect(r).toMatchObject({ minutes: 0, discarded: 2, gaps: 1 });
    expect(r.measuredRateHz).toBeCloseTo(50, 6);
    expect(store.gaps(SESSION)).toEqual([{ fromTs: T0, toTs: T0 + 119_980, cause: "gap" }]);
  });

  it("says while it runs, once, that the rate is not the declared one", async () => {
    for (const [hz, warnings] of [
      [50, 1],
      [100, 0],
    ] as const) {
      const { store, ingest } = await setup(false);
      const enc = new TextEncoder();
      const log: string[] = [];
      let warnedAt = -1;
      async function* chunks() {
        for (let i = 0; i < 400 * hz; i++) {
          const at = T0 + (i * 1000) / hz;
          // One lost frame is not another rate.
          if (i !== 1234) yield { bytes: enc.encode(`${at - T0} 5 1 2\n`), hostReceivedAtMs: at };
          if (warnedAt < 0 && log.length > 0) warnedAt = i / hz;
        }
      }
      const source = { synthetic: true, [Symbol.asyncIterator]: chunks, close: async () => {} };
      await runSampled({ source, ingest, store, uploader: null, log: (l) => log.push(l) });
      expect(log.filter((l) => l.includes("samples/s received"))).toHaveLength(warnings);
      if (warnings > 0) expect(warnedAt).toBeCloseTo(300, 0);
      store.close();
    }
  });

  it("keeps minutes of a constant signal, and says when a minute was already stored", async () => {
    const { store, ingest } = await setup(false);
    const enc = new TextEncoder();
    for (let i = 0; i < 12_000; i++)
      ingest.push(enc.encode(`${i * 10} 0.1 0.1 0.1\n`), T0 + i * 10);
    expect(ingest.finish("stop")).toMatchObject({ minutes: 2, invalid: [] });
    const again = new SampledIngest({
      store,
      deviceType: v2.SEISMOMETER_GENERIC,
      streamId: STREAM,
      sessionId: "again",
      newSessionId: () => "other",
      agentVersion: "test",
      timeProvenance: { source: "none", offsetMs: 0, measuredAt: T0 },
      synthetic: true,
      now: () => T0,
    });
    feed(again, 120, (i) => i * 10);
    expect(again.finish("stop")).toMatchObject({ minutes: 0, discarded: 2 });
    expect(store.discards("again").map((d) => d.reason)).toEqual(["duplicate", "duplicate"]);
  });

  it("parses frames by the device type and rejects non-sampled types", () => {
    const p = createFrameParser(v2.SEISMOMETER_GENERIC);
    expect(p.channels).toEqual([0, 1, 2]);
    expect(p.parse("123 1 -2 3")).toEqual({ kind: "frame", ticks: 123, values: [1, -2, 3] });
    expect(p.parse("# comment").kind).toBe("header");
    expect(p.parse("1 2 3").kind).toBe("malformed");
    expect(p.parse("1 2 x 3").kind).toBe("malformed");
    expect(p.parse("+ 2 3 4").kind).toBe("malformed");
    expect(p.parse("  ").kind).toBe("malformed");
    expect(() => createFrameParser(v2.MUNRA)).toThrow(/not a sampled type/);
  });

  it("counts malformed lines and refuses input after the session closed", async () => {
    const { ingest } = await setup(false);
    ingest.push(new TextEncoder().encode("1 2 3\r\n# x\r\n"), T0);
    expect(ingest.counters.malformedLines).toBe(1);
    ingest.finish("stop");
    expect(() => ingest.push(new Uint8Array([49]), T0)).toThrow(/closed/);
    expect(() => ingest.finish("stop")).toThrow(/already closed/);
  });
});

describe("a sampled stream when something fails", () => {
  const line = (i: number) => ({
    bytes: new TextEncoder().encode(`${i * 10} 5 1 2\n`),
    hostReceivedAtMs: T0 + i * 10,
  });

  it("keeps reading the device while an upload waits for the network", async () => {
    const { store, ingest } = await setup(false);
    let clock = T0;
    let read = 0;
    let answer: () => void = () => undefined;
    const network = new Promise<void>((resolve) => (answer = resolve));
    const provider = {
      startSession: () => network,
      endSession: () => network,
      writeSampledMinutes: () => Promise.reject(new dp.DataProviderError("unavailable")),
      writeSeismicEvents: () => Promise.reject(new dp.DataProviderError("unavailable")),
    };
    async function* chunks() {
      for (let i = 0; i < 50; i++) {
        clock += 1000;
        read += 1;
        yield line(i);
      }
    }
    const done = runSampled({
      source: { synthetic: true, [Symbol.asyncIterator]: chunks, close: async () => {} },
      ingest,
      store,
      uploader: new SampledUploader({ store, provider, streamId: STREAM, now: () => clock }),
      now: () => clock,
    });
    await new Promise((r) => setTimeout(r, 200));
    const readBeforeTheAnswer = read;
    answer();
    await done;
    expect(readBeforeTheAnswer).toBe(50);
    expect(store.outboxCounts()).toMatchObject({ pending: 0, uploaded: 2 });
  });

  it("asked to stop, it closes the session instead of leaving it open", async () => {
    const { store, ingest } = await setup(false);
    let close: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => (close = resolve));
    async function* chunks() {
      yield line(0);
      await closed;
    }
    const stop = new AbortController();
    const done = runSampled({
      source: {
        synthetic: true,
        [Symbol.asyncIterator]: chunks,
        close: async () => {
          close();
        },
      },
      ingest,
      store,
      uploader: null,
      signal: stop.signal,
    });
    setTimeout(() => stop.abort(), 20);
    await done;
    expect(store.getSession(SESSION)).toMatchObject({ endReason: "stop" });
    expect(store.sampleCount()).toBe(1);
  });

  it("closes at the next start a session that a crash left open, and counts what was lost", async () => {
    const { store, ingest } = await setup(false, T0);
    for (let i = 0; i < 15_000; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    expect(store.openSessions()).toHaveLength(1);
    expect(recoverSampledSessions(store, T0 - 1)).toEqual([SESSION]);
    expect(store.openSessions()).toEqual([]);
    // 150 s: two complete minutes; the third only existed in memory.
    expect(store.getSession(SESSION)).toMatchObject({
      endedAt: T0 + 149_990,
      endReason: "unknown",
      counters: { completeMinutes: 2, discardedMinutes: 1 },
    });
    const [item] = store.pending(STREAM, "session-end", 1e15, 5);
    expect(JSON.parse(item?.payload ?? "")).toMatchObject({
      endedAt: T0 + 149_990,
      endReason: "unknown",
      counters: { completeMinutes: 2, discardedPartialMinutes: 1 },
    });
    expect(recoverSampledSessions(store, T0 - 1)).toEqual([]);
  });

  it("a revoked session sets nothing aside: everything waits until someone signs in", async () => {
    const { store, ingest } = await setup(false);
    for (let i = 0; i < 13_000; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    ingest.finish("stop");
    const waiting = store.outboxCounts().pending;
    const denied = () => Promise.reject(new dp.DataProviderError("permission-denied"));
    // Good when the pass begins, revoked when the denial is checked.
    const answers: ("valid" | "invalid" | "unknown")[] = ["valid", "invalid", "unknown"];
    let now = T0;
    const uploader = new SampledUploader({
      store,
      provider: {
        startSession: denied,
        endSession: denied,
        writeSampledMinutes: denied,
        writeSeismicEvents: denied,
      },
      streamId: STREAM,
      now: () => now,
      session: async () => answers.shift() ?? "valid",
    });
    await uploader.flushOnce();
    await uploader.flushOnce();
    expect(store.outboxCounts()).toMatchObject({ parked: 0, pending: waiting });
    // With a good session a denial is final.
    now += 10 * 60_000;
    await uploader.flushOnce();
    expect(store.outboxCounts().parked).toBeGreaterThan(0);
  });

  it("one unreadable record is set aside; the rest of its batch is uploaded", async () => {
    const { store, provider, ingest } = await setup(true);
    store.enqueue(STREAM, "sampled-minute", "1", SESSION, "{}");
    store.enqueue(STREAM, "session-start", "bad", "bad", "not json");
    for (let i = 0; i < 13_000; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    ingest.finish("stop");
    await new SampledUploader({ store, provider, streamId: STREAM, now: () => T0 }).flushOnce();
    expect(store.outboxCounts()).toMatchObject({ pending: 0, parked: 2 });
    const page = await provider.readSampledMinutes(STREAM, { fromTs: T0, toTs: T0 + 180_000 });
    expect(page.items).toHaveLength(2);
  });

  it("a detector that is unplugged ends the session as a loss, not as an order to stop", async () => {
    const { store, ingest } = await setup(false);
    // The serial port reports an unplugged device as the end of the data, without an error.
    async function* chunks() {
      yield line(0);
    }
    const report = await runSampled({
      source: { [Symbol.asyncIterator]: chunks, close: async () => {} },
      ingest,
      store,
      uploader: null,
    });
    expect(store.getSession(SESSION)).toMatchObject({ endReason: "usbLoss" });
    expect(report.endReason).toBe("usbLoss");
  });

  it("never sends to one stream what was recorded for another", async () => {
    const { store, provider, ingest } = await setup(true);
    for (let i = 0; i < 13_000; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    ingest.finish("stop");
    const waiting = store.outboxCounts().pending;
    const other = "otherStreamOfThisMachine";
    await new SampledUploader({ store, provider, streamId: other, now: () => T0 }).flushOnce();
    expect(store.outboxCounts()).toMatchObject({ pending: waiting, parked: 0, uploaded: 0 });
    expect(
      (await provider.readSampledMinutes(other, { fromTs: T0, toTs: T0 + 180_000 })).items,
    ).toEqual([]);
    await new SampledUploader({ store, provider, streamId: STREAM, now: () => T0 }).flushOnce();
    expect(store.outboxCounts()).toMatchObject({ pending: 0, uploaded: waiting });
  });

  it("an order to stop during the last upload does not wait for the network", async () => {
    const { store, ingest } = await setup(false);
    const never = () => new Promise<never>(() => undefined);
    async function* chunks() {
      yield line(0);
    }
    const stop = new AbortController();
    const done = runSampled({
      source: { synthetic: true, [Symbol.asyncIterator]: chunks, close: async () => {} },
      ingest,
      store,
      uploader: new SampledUploader({
        store,
        provider: {
          startSession: never,
          endSession: never,
          writeSampledMinutes: never,
          writeSeismicEvents: never,
        },
        streamId: STREAM,
      }),
      signal: stop.signal,
      stopUploadMs: 50,
    }).then(() => "stopped");
    setTimeout(() => stop.abort(), 50);
    const late = new Promise((r) => setTimeout(() => r("still waiting"), 2000));
    expect(await Promise.race([done, late])).toBe("stopped");
  });

  it("a crash after a gap counts the minutes that had data, not the empty ones", async () => {
    const { store, ingest } = await setup(false, T0);
    // 30 s of data, five minutes without any, then 10 s more.
    for (let i = 0; i < 3050; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    for (let i = 33_050; i < 34_050; i++) ingest.push(line(i).bytes, line(i).hostReceivedAtMs);
    recoverSampledSessions(store, T0 - 1);
    expect(store.getSession(SESSION)?.counters).toMatchObject({
      completeMinutes: 0,
      discardedMinutes: 2,
    });
  });
});

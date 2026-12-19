import { describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { computeFrameFeatures, verifyFeatures, type MinuteFeatures } from "@muonhub/seismic";
import { v2 } from "@muonhub/shared";
import { createVirtualSeismometer, type SeismometerConfig } from "@muonhub/simulator";
import { openNodeSqlite } from "../store/sqlite.js";
import { createFrameParser } from "./frames.js";
import { SampledIngest } from "./ingest.js";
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

async function setup(withProvider: boolean) {
  const store = new SampledStore(await openNodeSqlite(":memory:"), () => T0);
  const provider = dp.createMemoryProviderV2();
  if (withProvider) await provider.createAccount("seis@example.org", "correct-horse-1");
  const ingest = new SampledIngest({
    store,
    deviceType: v2.SEISMOMETER_GENERIC,
    streamId: STREAM,
    sessionId: SESSION,
    agentVersion: "test",
    timeProvenance: { source: "gps", offsetMs: 0, measuredAt: T0 },
    synthetic: true,
    now: () => T0 + 480_000,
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

  it("parses frames by the device type and rejects non-sampled types", () => {
    const p = createFrameParser(v2.SEISMOMETER_GENERIC);
    expect(p.channels).toEqual([0, 1, 2]);
    expect(p.parse("123 1 -2 3")).toEqual({ kind: "frame", deviceMs: 123, values: [1, -2, 3] });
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

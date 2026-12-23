/**
 * Historical import (spec 0103 CA1–CA3): times per format, refusals, the live pipeline's minutes,
 * and an upload that adds nothing the second time.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { parseConfig } from "../config.js";
import { memoryLogger } from "../log.js";
import { Reporter } from "../reporter.js";
import { openLocalStore } from "../store/sqlite.js";
import { AuthManager } from "../sync/auth.js";
import { createMemoryCredentialStore } from "../sync/credentials.js";
import { munraLine } from "../testing/harness.js";
import { runImport } from "./cli.js";
import { ImportError, LineTimer, detectFormat, parseUtcOffset } from "./formats.js";
import { hashFile, refusal, stageFile, textLines } from "./importer.js";

const dirs: string[] = [];
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "muonhub-import-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** 2024-03-01 08:00:30 at the lab (UTC−5): a partial first minute, then whole ones. */
const START = Date.UTC(2024, 2, 1, 13, 0, 30);
const LINES = 300; // one event per second: 5 minutes from 08:00:30
const event = (i: number): string => munraLine(i + 1, 5000 + i * 1000).replace(/\r\n$/, "");
const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
/** The lab's local wall-clock text of an instant (UTC−5). */
function labLocal(ts: number): string {
  const d = new Date(ts - 5 * 3_600_000);
  return `${String(d.getUTCFullYear())}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}`;
}
const files = {
  mirror: (): string =>
    Array.from(
      { length: LINES },
      (_, i) => `${new Date(START + i * 1000).toISOString()}\t${event(i)}`,
    ).join("\n"),
  bridge: (): string =>
    [
      "# MuNRa Detector Data — 2024-03-01T08:00:29",
      "# Format: timestamp<TAB>raw_line",
      ...Array.from({ length: LINES }, (_, i) => `${labLocal(START + i * 1000)}\t${event(i)}`),
    ].join("\n"),
  log: (): string =>
    [
      "--- Log started by minicom at 2024-03-01T08:00:30 ---",
      ...Array.from({ length: LINES }, (_, i) => event(i)),
      "--- Log stopped at 2024-03-01T08:05:30 ---",
    ].join("\r\n"),
};

async function stage(text: string | Buffer, extra: Partial<Parameters<typeof stageFile>[0]> = {}) {
  const dir = tempDir();
  const file = join(dir, "data.log");
  writeFileSync(file, text);
  const store = await openLocalStore({ path: ":memory:" });
  const report = await stageFile({
    file,
    fileSha256: await hashFile(file),
    store,
    reporter: new Reporter(memoryLogger()),
    deviceType: v2.MUNRA,
    deviceId: "device-1",
    streamId: "historyStream0123456789",
    agentVersion: "6.0.0-test",
    gapMs: 120_000,
    ...extra,
  });
  const minutes = store.minutesInRange("historyStream0123456789", 0, Number.MAX_SAFE_INTEGER);
  return { report, minutes, store };
}

describe("formats (CA1)", () => {
  const timer = (format: "agent-mirror" | "v5-bridge" | "detector-log", o = {}) =>
    new LineTimer({ format, deviceTimeMs: () => undefined, ...o });

  it("detects each format from its first lines", () => {
    expect(detectFormat(files.mirror().split("\n").slice(0, 3))).toBe("agent-mirror");
    expect(detectFormat(files.bridge().split("\n").slice(0, 3))).toBe("v5-bridge");
    expect(detectFormat(files.log().split("\r\n").slice(0, 3))).toBe("detector-log");
  });
  it("strips the v5 bridge's time prefix and reads it in the lab's zone", () => {
    const t = timer("v5-bridge", { utcOffsetMin: parseUtcOffset("-05:00") });
    expect(t.next("2024-03-01 08:00:30.250\t1\t5000\t60")).toEqual({
      kind: "line",
      hostTs: Date.UTC(2024, 2, 1, 13, 0, 30, 250),
      text: "1\t5000\t60",
    });
    expect(t.next("# Session ended: 2024-03-01T09:00:00")).toEqual({ kind: "skip" });
  });
  it("refuses a zone-less file or header without --utc-offset, and a log with no anchor", () => {
    expect(() => timer("v5-bridge")).toThrow(ImportError);
    const header = timer("detector-log", { deviceTimeMs: () => 1 });
    expect(() => header.next("--- Log started at 2024-03-01T08:00:30 ---")).toThrow(/utc-offset/);
    const bare = timer("detector-log", { deviceTimeMs: () => 1 });
    expect(() => bare.next("1\t1000\t60")).toThrow(/--start/);
    expect(() => parseUtcOffset("5")).toThrow(ImportError);
  });
  it("times a detector log from its device clock; after a reset lines are untimed", () => {
    const device = (text: string) => Number(text.split("\t")[1]);
    const t = timer("detector-log", { deviceTimeMs: device, start: START });
    expect(t.next("1\t5000")).toMatchObject({ hostTs: START });
    expect(t.next("2\t7500")).toMatchObject({ hostTs: START + 2500 });
    expect(t.next("1\t100")).toEqual({ kind: "untimed" });
    expect(t.next("2\t1100")).toEqual({ kind: "untimed" });
    expect(t.anchorUsed).toBe("given");
  });
  it("unwraps a device clock that rolls over", () => {
    const device = (text: string) => Number(text.split("\t")[1]);
    const t = timer("detector-log", { deviceTimeMs: device, start: START, rolloverMs: 10_000 });
    t.next("1\t9000");
    expect(t.next("2\t500")).toMatchObject({ hostTs: START + 1500 });
  });
});

describe("staging through the live pipeline (CA2)", () => {
  it("every format gives the same complete minutes, partial ones discarded", async () => {
    const mirror = await stage(files.mirror());
    const bridge = await stage(files.bridge(), { utcOffsetMin: -300 });
    const log = await stage(files.log(), { utcOffsetMin: -300 });
    const strip = (ms: typeof mirror.minutes): unknown =>
      JSON.parse(JSON.stringify(ms).replace(/"imp[0-9a-f]{20}s\d{4}"/g, '""'));
    // 08:00:30–08:05:29: the minutes 08:01–08:04 are complete (60 events each); 08:00 and 08:05
    // are partial and discarded, as for live data.
    expect(mirror.minutes.map((m) => m.ts)).toEqual(
      [1, 2, 3, 4].map((k) => Date.UTC(2024, 2, 1, 13, k)),
    );
    expect(mirror.report).toMatchObject({ format: "agent-mirror", sessions: 1, minutes: 4 });
    expect(mirror.report.discardedPartialMinutes).toBeGreaterThanOrEqual(1);
    expect(strip(bridge.minutes)).toEqual(strip(mirror.minutes));
    expect(strip(log.minutes)).toEqual(strip(mirror.minutes));
    expect(log.report.anchor).toBe("header");
    expect(refusal(mirror.report)).toBeNull();
  });
  it("reads a gzip file and labels every session with its origin", async () => {
    const { report, store } = await stage(gzipSync(files.mirror()));
    expect(report.minutes).toBe(4);
    const start = store.pendingItems("session-start", Number.MAX_SAFE_INTEGER, 10);
    const session = v2.SessionSchema.parse(JSON.parse(start[0]!.payload));
    expect(session.importOrigin).toMatchObject({ format: "agent-mirror", anchor: "line" });
    expect(session.timeProvenance.source).toBe("none");
  });
  it("refuses a file that does not parse with the device type", async () => {
    const { report } = await stage(
      Array.from(
        { length: 200 },
        (_, i) => `${new Date(START + i * 1000).toISOString()}\thello`,
      ).join("\n"),
    );
    expect(refusal(report)).toMatch(/80 %/);
  });
});

describe("upload (CA3)", () => {
  async function world() {
    const memory = new dp.MemoryStore();
    const provider = dp.createMemoryProviderV2({ store: memory });
    const user = await provider.createAccount("owner@example.org", "pw-pw-pw-1");
    const stationId = "labStation0123456789AB";
    memory.docs.set(
      `stations/${stationId}`,
      v2.StationSchema.parse({
        schemaVersion: 2,
        id: stationId,
        ownerUid: user.uid,
        name: "Lab",
        location: { lat: -0.19, lon: -78.43, altitudeM: 2850, city: "Quito", countryCode: "EC" },
        publicPrecision: "approximate",
        visibility: "private",
        timezone: "America/Guayaquil",
        createdAt: START,
        updatedAt: START,
      }),
    );
    const credentials = createMemoryCredentialStore();
    credentials.write("token");
    const reporter = new Reporter(memoryLogger());
    const auth = new AuthManager(
      provider,
      {
        getRefreshToken: () => "token",
        signInWithRefreshToken: () => provider.signInWithEmail("owner@example.org", "pw-pw-pw-1"),
        checkSession: () => Promise.resolve(provider.currentUser() !== null),
      },
      credentials,
      reporter,
    );
    expect(await auth.restore()).toBe("restored");
    const stateDir = tempDir();
    const config = parseConfig({
      stateDir,
      source: { kind: "virtual", preset: "munra" },
      binding: { streamId: "liveStream0123456789AB", stationId, deviceId: "device-1" },
    });
    const file = join(stateDir, "lab.log");
    writeFileSync(file, files.mirror());
    const out: string[] = [];
    /** `elsewhere`: another machine (an empty state directory) importing the gzip copy. */
    const run = (elsewhere = false, dryRun = false, online = true) => {
      const dir = elsewhere ? tempDir() : stateDir;
      const target = elsewhere ? join(dir, "lab.log.gz") : file;
      if (elsewhere) writeFileSync(target, gzipSync(files.mirror()));
      return runImport(
        { file: target, dryRun },
        {
          config: { ...config, stateDir: dir },
          print: (l) => out.push(l),
          provider: online ? provider : null,
          auth,
          sleep: () => Promise.resolve(),
        },
      );
    };
    return { memory, provider, run, out };
  }

  it("creates a history stream, uploads once, and adds nothing on a second run", async () => {
    const w = await world();
    expect(await w.run()).toBe(0);
    const streams = [...w.memory.docs.entries()].filter(([k]) => /^streams\/[^/]+$/.test(k));
    expect(streams).toHaveLength(1);
    const stream = v2.StreamSchema.parse(streams[0]![1]);
    expect(stream.origin).toBe("import");
    const minutes = await w.provider.readMinutes(stream.id, { fromTs: 0, toTs: Date.now() });
    expect(minutes.items).toHaveLength(4);
    const rtdbSize = w.memory.rtdb.size;
    expect(await w.run()).toBe(0);
    expect(w.out.at(-1)).toMatch(/already imported/);
    // Another machine, the same content compressed: found on the server, nothing new.
    expect(await w.run(true)).toBe(0);
    expect(w.out.at(-1)).toMatch(/already imported into history stream/);
    expect(w.memory.rtdb.size).toBe(rtdbSize);
    expect([...w.memory.docs.keys()].filter((k) => /^streams\/[^/]+$/.test(k))).toHaveLength(1);
  });

  it("a dry run in the middle of an import does not lose its place", async () => {
    const w = await world();
    expect(await w.run(false, false, false)).toBe(1); // staged, not uploaded
    expect(await w.run(false, true)).toBe(0);
    expect(await w.run()).toBe(0);
    expect(w.out).toContain("resuming an import staged earlier");
    expect(w.out.at(-3)).not.toMatch(/already/);
  });

  it("a half imported file is never called imported", async () => {
    const w = await world();
    expect(await w.run()).toBe(0);
    const last = [...w.memory.rtdb.keys()]
      .filter((k) => k.startsWith("minutes/"))
      .sort()
      .at(-1)!;
    w.memory.rtdb.delete(last);
    expect(await w.run(true)).toBe(1);
    expect(w.out.at(-1)).toMatch(/only a part/);
  });
});

describe("files that are not what they seem", () => {
  const collect = async (chunks: string[]): Promise<string[]> => {
    const out: string[] = [];
    for await (const l of textLines(
      (async function* () {
        for (const c of chunks) yield Buffer.from(c);
      })(),
    ))
      out.push(l);
    return out;
  };

  it("reads every line end, also cut between two chunks", async () => {
    expect(await collect(["a\r", "\nb\rc\n\nd", "e\r"])).toEqual(["a", "b", "c", "", "de"]);
  });

  it("a line without end never fills the memory, and is counted as unreadable", async () => {
    const lines = await collect([...Array<string>(200).fill("1".repeat(100_000)), "\n5\n"]);
    expect(lines.map((l) => l.length)).toEqual([4097, 1]);
    const { report } = await stage(`${files.mirror()}\n${"9".repeat(1_000_000)}\n`);
    expect(report).toMatchObject({ dataLines: LINES + 1, untimedLines: 1 });
  });

  it("a date that does not exist gives no time", () => {
    const timer = new LineTimer({ format: "v5-bridge", utcOffsetMin: 0, deviceTimeMs: () => 0 });
    expect(timer.next("2024-02-30 08:00:00.000\tx").kind).toBe("untimed");
    expect(timer.next("2024-02-29 25:00:00.000\tx").kind).toBe("untimed");
    expect(timer.next("2024-02-29 08:00:00.000\tx").kind).toBe("line");
    const mirror = new LineTimer({ format: "agent-mirror", deviceTimeMs: () => 0 });
    expect(mirror.next("2023-02-29T08:00:00Z\tx").kind).toBe("untimed");
    const log = new LineTimer({ format: "detector-log", utcOffsetMin: 0, deviceTimeMs: () => 0 });
    expect(() => log.next("--- Log started at 2023-02-31T08:00:00 ---")).toThrow(ImportError);
    expect(() => log.next("--- Log started at 2023-02-31T08:00:00Z ---")).toThrow(/exists/);
  });

  it("stops before the disk is full", async () => {
    const many = Array.from(
      { length: 50_100 },
      (_, i) => `${new Date(START + i).toISOString()}\t#`,
    ).join("\n");
    await expect(stage(many, { roomLeft: async () => false })).rejects.toThrow(/disk/);
  });
});

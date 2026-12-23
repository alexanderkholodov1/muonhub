import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openLocalStore } from "../store/sqlite.js";
import type { LocalStore } from "../store/types.js";
import { ClockGate, parseChronyTracking } from "../clock/clock.js";
import { BundleError, exportBundle, importBundle, readBundle } from "./bundle.js";

const STREAM = "sOfflineA1b2C3d4E5f6G7h";
const OTHER = "sOtherZ9y8X7w6V5u4T3s2R";
const T0 = Date.UTC(2026, 11, 1);
const dirs: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "muonhub-bundle-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function stationWithPending(streamId = STREAM): Promise<LocalStore> {
  const store = await openLocalStore({ path: ":memory:" });
  for (let i = 0; i < 3; i++) {
    store.enqueue({
      streamId,
      kind: "minute",
      ts: T0 + i * 60_000,
      sessionId: "sess1",
      payload: JSON.stringify({ ts: T0 + i * 60_000, n: 100 + i }),
    });
  }
  store.enqueue({ streamId, kind: "session-start", ts: T0, sessionId: "sess1", payload: "{}" });
  store.logEvent("warn", "clock.unsynchronized", "no NTP", null, T0);
  store.logEvent("info", "serial.open", "port open", null, T0);
  return store;
}

describe("sealed session bundles (spec 0100 FR7)", () => {
  it("exports what waits for upload, sealed by checksums, with the clock log", async () => {
    const station = await stationWithPending();
    const dir = join(temp(), "b1");
    const m = exportBundle(station, dir, { agentVersion: "6.0.0-test", now: T0 + 1 });
    expect(m.items).toMatchObject({ minute: 3, "session-start": 1, hour: 0 });
    expect(m.streamIds).toEqual([STREAM]);
    const clock = readFileSync(join(dir, "clock.jsonl"), "utf8");
    expect(clock).toContain("clock.unsynchronized");
    expect(clock).not.toContain("serial.open");
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8")).toMatch(
      /^[0-9a-f]{64} {2}manifest\.json$/m,
    );
    expect(() => exportBundle(station, dir, { agentVersion: "x", now: T0 })).toThrow(BundleError);
  });

  it("imports into an agent of the same stream once; a second import adds nothing", async () => {
    const dir = join(temp(), "b2");
    exportBundle(await stationWithPending(), dir, { agentVersion: "x", now: T0 });
    const connected = await openLocalStore({ path: ":memory:" });
    expect(importBundle(connected, dir, { streamId: STREAM, now: T0 })).toMatchObject({
      added: 4,
      alreadyThere: 0,
    });
    expect(importBundle(connected, dir, { streamId: STREAM, now: T0 })).toMatchObject({
      added: 0,
      alreadyThere: 4,
    });
    expect(connected.outboxCounts().pending.minute).toBe(3);
  });

  it("refuses a bundle of another stream: the uploader would send it to this agent's stream", async () => {
    const dir = join(temp(), "b3");
    exportBundle(await stationWithPending(OTHER), dir, { agentVersion: "x", now: T0 });
    const connected = await openLocalStore({ path: ":memory:" });
    expect(() => importBundle(connected, dir, { streamId: STREAM, now: T0 })).toThrow(/stream/);
    expect(connected.outboxCounts().pending.minute).toBe(0);
  });

  it("refuses an altered, incomplete or padded bundle", async () => {
    const make = async (): Promise<string> => {
      const dir = join(temp(), "b");
      exportBundle(await stationWithPending(), dir, { agentVersion: "x", now: T0 });
      return dir;
    };
    const altered = await make();
    const outbox = join(altered, "outbox.jsonl");
    writeFileSync(outbox, readFileSync(outbox, "utf8").replace('"n\\":100', '"n\\":999'));
    expect(() => readBundle(altered)).toThrow(/checksum/);

    const extra = await make();
    writeFileSync(join(extra, "notes.txt"), "hi");
    expect(() => readBundle(extra)).toThrow(/exactly/);

    // Sealed again after a change: the numbers are still checked.
    for (const bad of ["1.5", "-1", "1e300"]) {
      const resealed = await make();
      const file = join(resealed, "outbox.jsonl");
      const text = readFileSync(file, "utf8").replace(/"rev":\d+/, `"rev":${bad}`);
      writeFileSync(file, text);
      const sums = join(resealed, "SHA256SUMS");
      const sum = createHash("sha256").update(text).digest("hex");
      writeFileSync(
        sums,
        readFileSync(sums, "utf8").replace(/^.*outbox\.jsonl$/m, `${sum}  outbox.jsonl`),
      );
      expect(() => readBundle(resealed)).toThrow(/not an upload item/);
    }

    const missing = await make();
    rmSync(join(missing, "clock.jsonl"));
    expect(() => readBundle(missing)).toThrow(/exactly/);
  });

  it("refuses to export when nothing waits for upload", async () => {
    const empty = await openLocalStore({ path: ":memory:" });
    expect(() => exportBundle(empty, join(temp(), "e"), { agentVersion: "x", now: T0 })).toThrow(
      /nothing/,
    );
  });
});

describe("time quality of an offline station (spec 0100 FR7)", () => {
  const gate = (o: { rtc?: boolean } = {}) => new ClockGate(() => T0, { hold: false, ...o });

  it("labels a GPS/PPS-disciplined clock gps, other synchronized clocks ntp", () => {
    const pps = parseChronyTracking(
      "50505300,PPS,1,1700000000.1,0.000000120,0,0,-1.250,0,0,0,0,0,Normal",
    );
    expect(pps?.reference).toBe("PPS");
    // chrony: +0.25 s is "slow of NTP time", so the host is 250 ms behind the reference.
    const slow = parseChronyTracking("A,x,2,1700000000.1,0.250000000,0,0,1.5,0,0,0,0,0,Normal");
    expect(slow?.offsetMs).toBe(-250);
    const g = gate();
    g.update({
      synchronized: true,
      offsetMs: 0.00012,
      driftPpm: -1.25,
      reference: "PPS",
      known: true,
    });
    expect(g.provenance()).toMatchObject({ source: "gps", offsetMs: 0.00012, driftPpm: -1.25 });
    g.update({ synchronized: true, offsetMs: 2, reference: "162.159.200.1", known: true });
    expect(g.provenance()).toMatchObject({ source: "ntp", offsetMs: 2 });
  });

  it("says rtc when unsynchronized with a declared RTC, none without one; no offset claimed", () => {
    const withRtc = gate({ rtc: true });
    withRtc.update({ synchronized: false, offsetMs: 40, known: true });
    expect(withRtc.provenance()).toEqual({ source: "rtc", offsetMs: 0, measuredAt: T0 });
    const bare = gate();
    bare.update({ synchronized: false, offsetMs: 40, known: false });
    expect(bare.provenance().source).toBe("none");
  });
});

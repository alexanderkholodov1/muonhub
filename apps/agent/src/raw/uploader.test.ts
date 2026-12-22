/** Spec 0108 CA2, CA3: pieces rebuild every raw line; a full space never loses any. */
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { openLocalStore } from "../store/sqlite.js";
import type { LocalStore, RawLineRow } from "../store/types.js";
import { RawUploader, firstPiece } from "./uploader.js";

const HOUR = 3_600_000;
const T0 = Math.floor(1_790_000_000_000 / (6 * HOUR)) * 6 * HOUR;

async function world() {
  let clock = T0;
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store, now: () => clock });
  const me = await provider.createAccount("a@example.org", "secret1");
  const [stationId, streamId] = [dp.newStationId(), dp.newStreamId()];
  store.plantDoc(`stations/${stationId}`, {
    schemaVersion: 2,
    id: stationId,
    ownerUid: me.uid,
    name: "Lab",
    location: { lat: 0, lon: 0, altitudeM: 0, city: "Quito", countryCode: "EC" },
    publicPrecision: "city",
    visibility: "private",
    timezone: "America/Guayaquil",
    createdAt: 1,
    updatedAt: 1,
  });
  store.plantDoc(`streams/${streamId}`, {
    schemaVersion: 2,
    id: streamId,
    ownerUid: me.uid,
    stationId,
    deviceId: "dev1",
    status: "active",
    createdAt: 1,
  });
  const local = await openLocalStore({ path: ":memory:" });
  const raised = new Set<string>();
  const make = () =>
    new RawUploader({
      store: local,
      provider,
      reporter: {
        report: () => undefined,
        raise: (code) => void raised.add(code),
        clear: (code) => void raised.delete(code),
      },
      isSignedIn: () => true,
      streamId,
      now: () => clock,
    });
  return {
    store,
    provider,
    local,
    raised,
    make,
    me,
    streamId,
    at: (ms: number) => {
      clock = ms;
    },
  };
}

let seq = 0;
const line = (ts: number, sessionId: string | null, text?: string): RawLineRow => {
  seq += 1;
  const t = text ?? `${String(seq)}\t${String(ts)}\t91\t2499\t1.3\t76497.9\t29.8`;
  return {
    deviceId: "dev1",
    sessionId,
    hostTs: ts,
    monotonicNs: "0",
    text: t,
    byteLength: t.length,
    flags: 0,
  };
};

async function cloudLines(w: Awaited<ReturnType<typeof world>>) {
  const out: v2.RawLineText[] = [];
  const pieces = (await w.provider.listRawPieces(w.streamId)).items.sort((a, b) =>
    a.id < b.id ? -1 : 1,
  );
  for (const p of pieces) {
    const text = gunzipSync(await w.provider.getRawPieceData(w.streamId, p.id)).toString("utf8");
    out.push(...v2.decodeRawLines(text, p.fromTs));
  }
  return { pieces, lines: out };
}
const texts = (local: LocalStore, from: number, to: number) =>
  local
    .rawLinesBetween(from, to)
    .filter((r) => r.sessionId !== null)
    .map((r) => [r.hostTs, r.text]);

describe("complete recordings", () => {
  it("uploads nothing until chosen, then only closed windows, and rebuilds every line", async () => {
    const w = await world();
    const up = w.make();
    w.local.appendRawLines([line(T0 + 1000, "s1", "before the choice")]);
    await up.tick();
    expect((await cloudLines(w)).pieces).toHaveLength(0);

    w.at(T0 + HOUR);
    await w.provider.setRecordingMode(w.streamId, "complete");
    const rows = Array.from({ length: 2000 }, (_, i) =>
      line(T0 + HOUR + i * 15_000, i < 1500 ? "s1" : "s2"),
    );
    rows.splice(700, 1, {
      ...line(rows[700]?.hostTs ?? 0, "s1", "bad \uFFFD byte"),
      rawBytes: new Uint8Array([98, 0xff, 13, 10, 0]),
    });
    w.local.appendRawLines(rows);
    w.at(T0 + HOUR + 10_000 * 60);
    await up.tick();
    // 2000 lines × 15 s cross two windows and one change of session; the last window is open.
    w.at(T0 + 24 * HOUR);
    await up.tick();
    const cloud = await cloudLines(w);
    expect(cloud.pieces.length).toBeGreaterThanOrEqual(3);
    expect(cloud.lines.map((l) => l.ts)).toEqual(rows.map((r) => r.hostTs));
    expect(cloud.lines.filter((_, i) => i !== 700).map((l) => l.text)).toEqual(
      rows.filter((_, i) => i !== 700).map((r) => r.text),
    );
    expect([...(cloud.lines[700]?.bytes ?? [])]).toEqual([98, 0xff, 13, 10, 0]);
  });

  it("after a restart that lost the cursor, stored pieces are recognised, not duplicated", async () => {
    const w = await world();
    await w.provider.setRecordingMode(w.streamId, "complete");
    w.local.appendRawLines([line(T0 + 1000, "s1"), line(T0 + 2000, "s1")]);
    w.at(T0 + 7 * HOUR);
    await w.make().tick();
    w.local.setMeta(`raw-cloud-cursor:${w.streamId}`, "0");
    const again = w.make();
    await again.tick();
    expect((await cloudLines(w)).pieces).toHaveLength(1);
    expect(again.status()).toMatchObject({ state: "ok", uploadedPieces: 0 });
  });

  it("with the space full it waits, says so, and continues when there is room", async () => {
    const w = await world();
    await w.provider.setRecordingMode(w.streamId, "complete");
    w.store.plantDoc(`storageUse/${w.me.uid}`, {
      uid: w.me.uid,
      bytes: v2.PERSON_SPACE_BYTES,
      updatedAt: 1,
    });
    w.local.appendRawLines([line(T0 + 1000, "s1"), line(T0 + 2000, "s1")]);
    w.at(T0 + 7 * HOUR);
    const up = w.make();
    await up.tick();
    expect(up.status().state).toBe("space-full");
    expect(w.raised.has("cloud-space-full")).toBe(true);
    w.store.plantDoc(`storageUse/${w.me.uid}`, { uid: w.me.uid, bytes: 0, updatedAt: 1 });
    w.at(T0 + 9 * HOUR);
    await up.tick();
    expect(w.raised.size).toBe(0);
    expect((await cloudLines(w)).lines.map((l) => [l.ts, l.text])).toEqual(
      texts(w.local, T0, T0 + 6 * HOUR),
    );
  });

  it("switching back to simplified still uploads what was recorded before the switch", async () => {
    const w = await world();
    await w.provider.setRecordingMode(w.streamId, "complete");
    const up = w.make();
    w.local.appendRawLines([line(T0 + 1000, "s1")]);
    w.at(T0 + 20 * 60_000);
    await up.tick();
    await w.provider.setRecordingMode(w.streamId, "simplified");
    w.at(T0 + 40 * 60_000);
    await up.tick();
    w.local.appendRawLines([line(T0 + 41 * 60_000, "s1")]);
    w.at(T0 + 9 * HOUR);
    await up.tick();
    expect((await cloudLines(w)).lines.map((l) => l.ts)).toEqual([T0 + 1000]);
    expect(up.status()).toMatchObject({ mode: "simplified", state: "off" });
  });

  it("complete, simplified and complete again keeps what was still waiting for room", async () => {
    const w = await world();
    await w.provider.setRecordingMode(w.streamId, "complete");
    w.store.plantDoc(`storageUse/${w.me.uid}`, {
      uid: w.me.uid,
      bytes: v2.PERSON_SPACE_BYTES,
      updatedAt: 1,
    });
    const up = w.make();
    w.local.appendRawLines([line(T0 + 1000, "s1")]);
    w.at(T0 + 7 * HOUR);
    await up.tick();
    await w.provider.setRecordingMode(w.streamId, "simplified");
    w.at(T0 + 9 * HOUR);
    await up.tick();
    w.store.plantDoc(`storageUse/${w.me.uid}`, { uid: w.me.uid, bytes: 0, updatedAt: 1 });
    w.at(T0 + 10 * HOUR);
    await w.provider.setRecordingMode(w.streamId, "complete");
    w.local.appendRawLines([line(T0 + 10 * HOUR + 1000, "s2")]);
    for (const h of [11, 13, 19, 21]) {
      w.at(T0 + h * HOUR);
      await up.tick();
    }
    expect((await cloudLines(w)).lines.map((l) => l.ts)).toEqual([
      T0 + 1000,
      T0 + 10 * HOUR + 1000,
    ]);
    expect(up.status()).toMatchObject({ mode: "complete", state: "ok" });
  });

  it("cuts a piece at the session, the window and the line limit", () => {
    const rows = [T0, T0 + 1, T0 + 2].map((ts, i) => ({ ...line(ts, "s1"), id: i + 1 }));
    expect(firstPiece(rows, 2)).toMatchObject({ closed: true, lines: [{ id: 1 }, { id: 2 }] });
    expect(firstPiece(rows)).toMatchObject({ closed: false });
    expect(firstPiece([...rows, { ...line(T0 + 6 * HOUR, "s1"), id: 4 }])).toMatchObject({
      closed: true,
      lines: [{ id: 1 }, { id: 2 }, { id: 3 }],
    });
  });
});

/**
 * Provider integration tests for the v2 data layer against the Firebase Emulator Suite
 * (Auth + Firestore + Realtime Database). Run via `pnpm test:emulator`; skipped otherwise.
 * Real client identities (owner, editor, viewer, stranger, anonymous) go through the security rules.
 */
import { newStationId, newStreamId } from "./public-station.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getApp } from "firebase/app";
import { getDatabase, goOffline, goOnline } from "firebase/database";
import { disableNetwork, enableNetwork, getFirestore } from "firebase/firestore";
import { v2 } from "@muonhub/shared";
import { createFirebaseProviderV2 } from "./firebase-provider.js";
import type { DataProviderV2 } from "./interface.js";
import type { Page } from "./quarantine.js";
import { daySummary, minute } from "./fixtures.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const firestoreHost = process.env["FIRESTORE_EMULATOR_HOST"];
const databaseHost = process.env["FIREBASE_DATABASE_EMULATOR_HOST"];
const emulatorOn = Boolean(authHost && firestoreHost && databaseHost);
const describeEmu = emulatorOn ? describe : describe.skip;

const PROJECT = "demo-muonhub";
const DB_NS = `${PROJECT}-default-rtdb`;

function hostPort(value: string | undefined): { host: string; port: number } {
  const [host, port] = (value ?? "127.0.0.1:0").split(":");
  return { host: host ?? "127.0.0.1", port: Number(port) };
}

let appSeq = 0;
/** The Firebase app behind each provider (to take it offline in a test). */
const appNames = new WeakMap<DataProviderV2, string>();
function connect(): DataProviderV2 {
  appSeq += 1;
  const appName = `v2-test-${appSeq}-${Date.now()}`;
  const provider = createFirebaseProviderV2({
    apiKey: "fake-api-key",
    projectId: PROJECT,
    databaseURL: `https://${DB_NS}.firebaseio.com`,
    appName,
    emulators: {
      auth: `http://${authHost}`,
      firestore: hostPort(firestoreHost),
      database: hostPort(databaseHost),
    },
  });
  appNames.set(provider, appName);
  return provider;
}

/** Admin-bypass seeding through the emulators' REST APIs (`Authorization: Bearer owner`). */
async function seedRtdb(path: string, value: unknown): Promise<void> {
  const res = await fetch(`http://${databaseHost}/${path}.json?ns=${DB_NS}`, {
    method: "PUT",
    headers: { Authorization: "Bearer owner" },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error(`seed failed: ${res.status}`);
}

async function readRtdb(path: string): Promise<unknown> {
  const res = await fetch(`http://${databaseHost}/${path}.json?ns=${DB_NS}`, {
    headers: { Authorization: "Bearer owner" },
  });
  return (await res.json()) as unknown;
}

/** Firestore REST value encoding, for admin-bypass seeding of a document. */
function firestoreValue(value: unknown): unknown {
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  const fields = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, firestoreValue(v)]);
  return { mapValue: { fields: Object.fromEntries(fields) } };
}

async function seedFirestore(path: string, data: Record<string, unknown>): Promise<void> {
  const url = `http://${firestoreHost}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: (firestoreValue(data) as { mapValue: { fields: unknown } }).mapValue.fields,
    }),
  });
  if (!res.ok) throw new Error(`seed failed: ${res.status}`);
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

interface Actor {
  provider: DataProviderV2;
  uid: string;
}

let counter = 0;
async function newActor(): Promise<Actor> {
  counter += 1;
  const provider = connect();
  const email = `actor${counter}-${Date.now()}@example.org`;
  const user = await provider.createAccount(email, "CorrectHorse123!");
  const username = `user${counter}x${Date.now().toString(36)}`.slice(0, 30);
  await provider.createUserProfile({
    schemaVersion: 2,
    uid: user.uid,
    displayName: `Actor ${counter}`,
    username,
    email,
    createdAt: Date.now(),
  });
  return { provider, uid: user.uid };
}

const minuteNow = (): number => Math.floor(Date.now() / 60_000) * 60_000;

describeEmu("data layer v2 against the emulators", () => {
  let owner: Actor;
  let viewer: Actor;
  let stranger: Actor;
  let anonymous: DataProviderV2;
  let station: v2.Station;
  let streamId: string;

  beforeAll(async () => {
    [owner, viewer, stranger] = await Promise.all([newActor(), newActor(), newActor()]);
    anonymous = connect();
    const stationId = newStationId();
    station = {
      schemaVersion: 2,
      id: stationId,
      ownerUid: owner.uid,
      name: "Emulator lab",
      location: { lat: -0.1963, lon: -78.4356, altitudeM: 2850, city: "Quito", countryCode: "EC" },
      publicPrecision: "approximate",
      visibility: "public",
      timezone: "America/Guayaquil",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    streamId = newStreamId();
  });

  afterAll(async () => {
    await Promise.all([owner, viewer, stranger].map((a) => a.provider.close()));
    await anonymous.close();
  });

  it("creates a station with its public projection; anonymous sees only the projection", async () => {
    await owner.provider.createStation(station);
    await expect(owner.provider.createStation(station)).rejects.toMatchObject({
      code: expect.stringMatching(/already-exists|permission-denied/),
    });
    const mine = await owner.provider.listMyStations();
    expect(mine.items.map((s) => s.id)).toContain(station.id);
    const pub = await anonymous.listPublicStations();
    const projection = pub.items.find((p) => p.id === station.id);
    expect(projection?.point).toEqual({ lat: -0.2, lon: -78.5 });
    expect(JSON.stringify(projection)).not.toContain("-0.1963");
    await expect(anonymous.getStation(station.id)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(stranger.provider.getStation(station.id)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("registers a device, stream, and session; metadata update never touches history", async () => {
    const deviceId = `dev-${Date.now()}`;
    await owner.provider.createDevice({
      schemaVersion: 2,
      id: deviceId,
      ownerUid: owner.uid,
      stationId: station.id,
      deviceType: { id: "cosmicwatch-v2", version: 1 },
      label: "CosmicWatch #1",
      geometry: {
        activeAreaCm2: 25,
        thicknessCm: 1,
        material: "EJ-200",
        orientation: "horizontal",
      },
      status: "active",
      createdAt: Date.now(),
    });
    await owner.provider.createStream({
      schemaVersion: 2,
      id: streamId,
      ownerUid: owner.uid,
      stationId: station.id,
      deviceId,
      status: "active",
      // `since` of the mirror: minutes before it are denied, so the test stream starts days ago.
      createdAt: Date.now() - 6 * 86_400_000,
    });
    await owner.provider.startSession({
      schemaVersion: 2,
      id: "session-1",
      streamId,
      startedAt: Date.now(),
      agentVersion: "test",
      deviceTypeVersion: 1,
      timeProvenance: { source: "ntp", offsetMs: 0, measuredAt: Date.now() },
      counters: {
        completeMinutes: 0,
        discardedPartialMinutes: 0,
        quarantinedLines: 0,
        eventIdGaps: 0,
      },
    });
    await owner.provider.updateDevice(deviceId, { label: "Renamed" });
    expect((await owner.provider.getDevice(deviceId))?.label).toBe("Renamed");
    // Stranger cannot create a stream on the owner's station.
    await expect(
      stranger.provider.createStream({
        schemaVersion: 2,
        id: newStreamId(),
        ownerUid: owner.uid,
        stationId: station.id,
        deviceId,
        status: "active",
        createdAt: Date.now(),
      }),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("writes minutes once and reads a range page by page", async () => {
    const base = minuteNow() - 30 * 60_000;
    const records = Array.from({ length: 25 }, (_, i) =>
      minute(0, { ts: base + i * 60_000, sessionId: "session-1" }),
    );
    const first = await owner.provider.writeMinutes(streamId, records);
    expect(first).toMatchObject({ written: 25, alreadyExisted: [] });
    const again = await owner.provider.writeMinutes(streamId, [records[3] as v2.MinuteRecord]);
    expect(again.alreadyExisted).toEqual([base + 3 * 60_000]);
    expect(again.written).toBe(0);

    const seen: number[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<DataProviderV2["readMinutes"]>> =
        await owner.provider.readMinutes(streamId, {
          fromTs: base,
          toTs: base + 25 * 60_000,
          limit: 10,
          cursor,
        });
      seen.push(...page.items.map((m) => m.ts));
      expect(page.quarantine.count).toBe(0);
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toHaveLength(25);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it("writes sampled minutes and seismic events once and reads them back (spec 0097)", async () => {
    const base = minuteNow() - 10 * 60_000;
    const recipe = { id: "seismic-minute-features" as const, version: 1 };
    const ch = (channel: number, warm: boolean): v2.ChannelFeatures =>
      warm
        ? { channel, samples: 6000, mean: 5, rms: 1, peak: 3, min: 1, max: 9, warmup: true }
        : {
            channel,
            samples: 6000,
            mean: 5,
            rms: 1,
            peak: 3,
            min: 1,
            max: 9,
            bandRms: 0.4,
            triggers: 1,
            warmup: false,
          };
    const records: v2.SampledMinuteRecord[] = Array.from({ length: 5 }, (_, i) => ({
      schemaVersion: 2,
      ts: base + i * 60_000,
      sessionId: "session-1",
      recipe,
      rateHz: 100,
      unit: "count",
      channels: [ch(0, i === 0), ch(1, i === 0), ch(2, i === 0)],
    }));
    expect(await owner.provider.writeSampledMinutes(streamId, records)).toMatchObject({
      written: 5,
    });
    const again = await owner.provider.writeSampledMinutes(streamId, [
      records[2] as v2.SampledMinuteRecord,
    ]);
    expect(again.alreadyExisted).toEqual([base + 120_000]);
    const page = await owner.provider.readSampledMinutes(streamId, {
      fromTs: base,
      toTs: base + 300_000,
    });
    expect(page.items).toEqual(records);
    expect(page.quarantine.count).toBe(0);
    const event: v2.SeismicEvent = {
      schemaVersion: 2,
      sessionId: "session-1",
      recipe,
      channel: 0,
      onsetTs: base + 61_230,
      endTs: base + 64_230,
      durationMs: 3000,
      peak: 12.5,
      maxRatio: 5.5,
      truncated: false,
    };
    expect(await owner.provider.writeSeismicEvents(streamId, [event])).toMatchObject({
      written: 1,
    });
    const events = await owner.provider.readSeismicEvents(streamId, {
      fromTs: base,
      toTs: base + 300_000,
    });
    expect(events.items).toEqual([event]);
    await expect(
      stranger.provider.readSampledMinutes(streamId, { fromTs: base, toTs: base + 60_000 }),
    ).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("reads only from the server: offline, a cached session or minute never answers a read", async () => {
    const base = minuteNow() - 30 * 60_000;
    // Online: both reads succeed (and leave the data in the SDK caches).
    expect((await owner.provider.getSession(streamId, "session-1"))?.id).toBe("session-1");
    expect(await owner.provider.getSession(streamId, "no-such-session")).toBeNull();
    const online = await owner.provider.readMinutes(streamId, {
      fromTs: base,
      toTs: base + 60_000,
    });
    expect(online.items).toHaveLength(1);
    const app = getApp(appNames.get(owner.provider) as string);
    await disableNetwork(getFirestore(app));
    goOffline(getDatabase(app));
    try {
      await expect(owner.provider.getSession(streamId, "session-1")).rejects.toMatchObject({
        code: "unavailable",
      });
      await expect(
        owner.provider.readMinutes(streamId, { fromTs: base, toTs: base + 60_000 }),
      ).rejects.toMatchObject({ code: "unavailable" });
    } finally {
      goOnline(getDatabase(app));
      await enableNetwork(getFirestore(app));
    }
    expect((await owner.provider.getSession(streamId, "session-1"))?.id).toBe("session-1");
  });

  it("refuses a future minute and denies non-members a read larger than the public page", async () => {
    await expect(
      owner.provider.writeMinutes(streamId, [
        minute(0, { ts: minuteNow() + 10 * 60_000, sessionId: "session-1" }),
      ]),
    ).rejects.toMatchObject({ code: "permission-denied" });
    // Larger than a visitor's page of a public station (spec 0107): only members may read it.
    const range = { fromTs: minuteNow() - 3_600_000, toTs: minuteNow() + 60_000, limit: 2000 };
    await expect(anonymous.readMinutes(streamId, range)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(stranger.provider.readMinutes(streamId, range)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      stranger.provider.writeMinutes(streamId, [minute(0, { ts: minuteNow() - 90 * 60_000 })]),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("quarantines a corrupt minute written outside the client API", async () => {
    const ts = minuteNow() - 600 * 60_000;
    await seedRtdb(`minutes/${streamId}/${v2.minuteKey(ts)}`, { v: 2, s: "x", n: "bad" });
    const page = await owner.provider.readMinutes(streamId, { fromTs: ts, toTs: ts + 60_000 });
    expect(page.items).toEqual([]);
    expect(page.quarantine.count).toBe(1);
  });

  it("shares with a viewer, who can read minutes but not write; removal revokes", async () => {
    await owner.provider.addMember(station.id, viewer.uid, "viewer");
    // Larger than a visitor's page of a public station (spec 0107): only members may read it.
    const range = { fromTs: minuteNow() - 3_600_000, toTs: minuteNow() + 60_000, limit: 2000 };
    expect((await viewer.provider.readMinutes(streamId, range)).items.length).toBeGreaterThan(0);
    expect((await viewer.provider.listSharedWithMe()).items.map((s) => s.station.id)).toContain(
      station.id,
    );
    await expect(
      viewer.provider.writeMinutes(streamId, [minute(0, { ts: minuteNow() - 1_000 * 60_000 })]),
    ).rejects.toMatchObject({ code: "permission-denied" });
    await owner.provider.removeMember(station.id, viewer.uid);
    await expect(viewer.provider.readMinutes(streamId, range)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("stores and ranges day summaries; public viewers read them, gaps stay absent", async () => {
    await owner.provider.putDaySummary({ ...daySummary("2026-10-01"), streamId });
    await owner.provider.putDaySummary({ ...daySummary("2026-10-03"), streamId });
    const r = await owner.provider.listDaySummaries(streamId, "2026-10-01", "2026-10-05");
    expect(r.items.map((d) => d.day)).toEqual(["2026-10-01", "2026-10-03"]);
    expect(await owner.provider.getDaySummary(streamId, "2026-10-02")).toBeNull();
    const asAnonymous = await anonymous.getDaySummary(streamId, "2026-10-01");
    expect(asAnonymous?.day).toBe("2026-10-01");
  });

  it("pushes live events in a batch, delivers the window then new events, and prunes by time", async () => {
    const t = Date.now();
    await owner.provider.pushLiveEvents(streamId, [
      { t, amplitude: 1 },
      { t, amplitude: 2 },
    ]);
    const received: number[] = [];
    const errors: Error[] = [];
    const off = owner.provider.subscribeLive(streamId, {
      onData: (e) => received.push(e.amplitude),
      onError: (e) => errors.push(e),
      onInvalid: () => undefined,
    });
    await waitFor(() => received.length >= 2, "initial window");
    await owner.provider.pushLiveEvents(streamId, [{ t: Date.now(), amplitude: 3 }]);
    await waitFor(() => received.length >= 3, "new event");
    expect(received.sort()).toEqual([1, 2, 3]);
    off();
    expect(errors).toEqual([]);

    const old = Date.now() - 20 * 60_000;
    await seedRtdb(`live/${streamId}/events/${v2.minuteKey(old)}aaaa`, { t: old, a: 9 });
    const pruned = await owner.provider.pruneLive(streamId);
    expect(pruned.removed).toBe(1);
  });

  it("delivers a subscription failure on the error channel", async () => {
    const errors: Error[] = [];
    const off = stranger.provider.subscribeLive(streamId, {
      onData: () => undefined,
      onError: (e) => errors.push(e),
      onInvalid: () => undefined,
    });
    await waitFor(() => errors.length > 0, "error callback");
    expect(errors[0]).toMatchObject({ code: "permission-denied" });
    off();
  });

  it("writes status; the public part is readable anonymously, the full status is not", async () => {
    await owner.provider.setStatus(
      streamId,
      { lastSeenAt: Date.now(), agentOnline: true, rawRatePerMin: 12 },
      { publish: true },
    );
    expect((await owner.provider.getStatus(streamId))?.rawRatePerMin).toBe(12);
    expect((await anonymous.getStatusPublic(streamId))?.agentOnline).toBe(true);
    await expect(anonymous.getStatus(streamId)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("a visitor without an account finds the streams of a public station and reads them", async () => {
    await owner.provider.refreshPublicProjection(station.id);
    const seen = await anonymous.getPublicStation(station.id);
    expect(seen?.streams?.map((s) => s.id)).toContain(streamId);
    expect(JSON.stringify(seen)).not.toContain(owner.uid);
    const toTs = minuteNow() + 60_000;
    const query = { fromTs: toTs - 7 * 86_400_000, toTs };
    const mine = await owner.provider.readMinutes(streamId, query);
    const theirs = await anonymous.readPublicMinutes(streamId, query);
    expect(mine.items.length).toBeGreaterThan(0);
    expect(theirs.items).toEqual(mine.items);
    const paged: v2.MinuteRecord[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<v2.MinuteRecord> = await anonymous.readPublicMinutes(streamId, {
        ...query,
        limit: 7,
        cursor,
      });
      paged.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(paged).toEqual(mine.items);
    await expect(
      anonymous.readPublicMinutes(streamId, { ...query, fromTs: query.fromTs - 60_000 }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(anonymous.readPublicMinutes(newStreamId(), query)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("lists device types as the rules allow: published ones and the caller's own drafts", async () => {
    const template = v2.BUILTIN_DEVICE_TYPES[0];
    if (template === undefined) throw new Error("no built-in device type");
    const suffix = String(Date.now());
    const builtin = { ...template, id: `emu-builtin-${suffix}`, status: "builtin" as const };
    await seedFirestore(`deviceTypes/${builtin.id}`, builtin);
    const draft = (id: string, uid: string): v2.DeviceType => ({
      ...template,
      id,
      status: "draft",
      authorUid: uid,
    });
    await owner.provider.publishDeviceType(draft(`emu-own-${suffix}`, owner.uid));
    await stranger.provider.publishDeviceType(draft(`emu-other-${suffix}`, stranger.uid));

    // Regression: an unconstrained list was denied to every non-admin, so no member could register
    // a device from the web app.
    const mine = (await owner.provider.listDeviceTypes()).items.map((t) => t.id);
    expect(mine).toContain(builtin.id);
    expect(mine).toContain(`emu-own-${suffix}`);
    expect(mine).not.toContain(`emu-other-${suffix}`);
    const anyone = (await anonymous.listDeviceTypes()).items.map((t) => t.id);
    expect(anyone).toContain(builtin.id);
    expect(anyone).not.toContain(`emu-own-${suffix}`);
  });

  it("publishes the public profile with the account: others read the name, never the email", async () => {
    const seen = await stranger.provider.getPublicProfile(owner.uid);
    expect(seen?.uid).toBe(owner.uid);
    expect(seen?.displayName).toMatch(/^Actor /);
    expect(Object.keys(seen ?? {})).not.toContain("email");
    await expect(anonymous.getPublicProfile(owner.uid)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await viewer.provider.updateDisplayName(viewer.uid, "Dr. Viewer");
    expect((await owner.provider.getPublicProfile(viewer.uid))?.displayName).toBe("Dr. Viewer");
    expect((await viewer.provider.publishPublicProfile()).displayName).toBe("Dr. Viewer");
  });

  it("stores, converts and restores a complete recording, and its space follows the station", async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const at = Date.now();
    const upload = {
      data,
      piece: {
        schemaVersion: 2 as const,
        id: `${String(at - 60_000)}-sess1`,
        streamId,
        sessionId: "sess1",
        fromTs: at - 60_000,
        toTs: at - 1000,
        lines: 3,
        minutes: 0,
        bytes: data.length,
        sha256: "b".repeat(64),
        createdAt: at,
      },
    };
    await owner.provider.setRecordingMode(streamId, "complete");
    expect((await owner.provider.getStream(streamId))?.recording).toBe("complete");
    expect(await owner.provider.putRawPiece(upload)).toBe("stored");
    expect(await owner.provider.putRawPiece(upload)).toBe("duplicate");
    expect([...(await owner.provider.getRawPieceData(streamId, upload.piece.id))]).toEqual([
      ...data,
    ]);
    expect(await owner.provider.getStorageOverview()).toMatchObject({
      bytes: 5,
      limitBytes: v2.PERSON_SPACE_BYTES,
      stations: [{ stationId: station.id, bytes: 5, trashBytes: 0 }],
    });
    await owner.provider.trashRawPiece(streamId, upload.piece.id);
    expect(await owner.provider.getStorageOverview()).toMatchObject({
      bytes: 0,
      stations: [{ trashBytes: 5 }],
    });
    expect(await owner.provider.restoreRawPiece(streamId, upload.piece.id)).toBe("restored");
    expect((await owner.provider.listRawPieces(streamId)).items).toEqual([upload.piece]);
    await expect(stranger.provider.putRawPiece(upload)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await owner.provider.setRecordingMode(streamId, "simplified");
    expect((await owner.provider.getStream(streamId))?.recording).toBeUndefined();
  });

  it("moves an imported recording into a public experiment and back (spec 0110)", async () => {
    const p = owner.provider;
    const experiment: v2.Station = {
      ...station,
      id: newStationId(),
      name: "Flight",
      visibility: "public",
      publicPrecision: "city",
      experiment: {
        description: "A detector on a plane",
        route: [
          { lat: 0, lon: -78, altitudeM: 2400 },
          { lat: 4, lon: -74, altitudeM: 11_000 },
        ],
      },
    };
    await p.createStation(experiment);
    const live = await p.getStream(streamId);
    if (live === null) throw new Error("no stream");
    const id = newStreamId();
    const ts = Date.UTC(2021, 5, 1, 12, 0);
    await p.createStream(
      { ...live, id, status: "stopped", origin: "import", createdAt: Date.now() },
      { since: ts },
    );
    await p.moveHistoryStream(id, experiment.id);
    const moved = await p.getStream(id);
    expect(moved).toMatchObject({ stationId: experiment.id });
    expect((await p.getDevice(moved?.deviceId ?? ""))?.stationId).toBe(experiment.id);
    const shown = await p.getPublicStation(experiment.id);
    expect(shown?.experiment).toEqual({ description: "A detector on a plane" });
    expect(shown?.streams).toMatchObject([{ id, history: true }]);
    // A visitor reads it where it is now, and not in a private place.
    const range = { fromTs: ts, toTs: ts + 3_600_000 };
    expect((await stranger.provider.readPublicMinutes(id, range)).items).toEqual([]);
    const hidden = { ...experiment, id: newStationId(), visibility: "private" as const };
    await p.createStation(hidden);
    await p.moveHistoryStream(id, hidden.id);
    await expect(stranger.provider.readPublicMinutes(id, range)).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect((await p.getPublicStation(experiment.id))?.streams).toEqual([]);
    // Back where it was recorded, with its own device and no second copy.
    await p.moveHistoryStream(id, station.id);
    expect((await p.getStream(id))?.deviceId).toBe(live.deviceId);
    await expect(p.moveHistoryStream(streamId, experiment.id)).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await p.deleteStation(experiment.id);
    await p.deleteStation(hidden.id);
  });

  it("offers, withdraws, declines and accepts a station; the former owner loses access", async () => {
    await owner.provider.offerOwnership(station.id, stranger.uid);
    await owner.provider.removeOwnershipOffer(station.id);
    expect(await owner.provider.getOwnershipOffer(station.id)).toBeNull();
    await owner.provider.offerOwnership(station.id, stranger.uid);
    await stranger.provider.removeOwnershipOffer(station.id);
    await owner.provider.offerOwnership(station.id, stranger.uid);
    expect((await stranger.provider.listOffersToMe()).items).toHaveLength(1);
    // The former owner writes its access in the Realtime Database until the hand-over: without the
    // right to take it over nothing is accepted, and a false `public` does not survive.
    await seedRtdb(`stationAccess/${station.id}/pendingOwner`, null);
    await expect(stranger.provider.acceptOwnership(station.id)).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect((await owner.provider.getStation(station.id))?.ownerUid).toBe(owner.uid);
    await seedRtdb(`stationAccess/${station.id}/pendingOwner`, stranger.uid);
    const wasPublic = (await owner.provider.getStation(station.id))?.visibility === "public";
    await seedRtdb(`stationAccess/${station.id}/public`, !wasPublic);
    await stranger.provider.acceptOwnership(station.id);
    expect(await readRtdb(`stationAccess/${station.id}/public`)).toBe(wasPublic);
    await stranger.provider.acceptOwnership(station.id); // a repeat changes nothing
    const now = await stranger.provider.getStation(station.id);
    expect(now?.ownerUid).toBe(stranger.uid);
    expect((await stranger.provider.getTransfer(now?.transferId ?? ""))?.from).toBe(owner.uid);
    const devices = (await stranger.provider.listDevices(station.id)).items;
    expect(devices.every((d) => d.ownerUid === stranger.uid)).toBe(true);
    expect((await stranger.provider.getStorageOverview()).bytes).toBe(5);
    expect((await owner.provider.getStorageOverview()).bytes).toBe(0);
    await expect(
      owner.provider.updateStation(station.id, { name: "Hijack" }),
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(
      owner.provider.writeMinutes(streamId, [minute(0, { ts: minuteNow() - 2_000 * 60_000 })]),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("deletes a station and restores it, private", async () => {
    await stranger.provider.deleteStation(station.id);
    expect((await stranger.provider.listMyStations()).items).toEqual([]);
    expect((await stranger.provider.getStorageOverview()).bytes).toBe(0);
    expect((await stranger.provider.listDeletedStations()).items).toHaveLength(1);
    await stranger.provider.restoreStation(station.id);
    const back = await stranger.provider.getStation(station.id);
    expect(back?.deletedAt).toBeUndefined();
    expect(back?.visibility).toBe("private");
    expect((await stranger.provider.getStorageOverview()).bytes).toBe(5);
  });
});

describeEmu("account deletion through the provider (spec 0106 FR7)", () => {
  it("applies each choice, keeps offers open and ends the sign-in", async () => {
    const [leaving, heir, admin] = await Promise.all([newActor(), newActor(), newActor()]);
    await seedFirestore(`admins/${admin.uid}`, {
      uid: admin.uid,
      addedBy: admin.uid,
      addedAt: Date.now() - 1000,
    });
    await seedRtdb(`admins/${admin.uid}`, true);
    const make = async (name: string): Promise<string> => {
      const id = newStationId();
      const at = Date.now();
      await leaving.provider.createStation({
        schemaVersion: 2,
        id,
        ownerUid: leaving.uid,
        name,
        location: { lat: 0, lon: 0, altitudeM: 0, city: "Quito", countryCode: "EC" },
        publicPrecision: "city",
        visibility: "private",
        timezone: "America/Guayaquil",
        createdAt: at,
        updatedAt: at,
      });
      return id;
    };
    const [alone, left, offered] = [await make("Alone"), await make("Left"), await make("Offered")];
    await leaving.provider.deleteMyAccount({
      [left]: { kind: "custody" },
      [offered]: { kind: "offer", toUid: heir.uid },
    });
    expect(leaving.provider.currentUser()).toBeNull();
    const custody = new Map(
      (await admin.provider.listCustodyStations()).items.map((s) => [s.id, s]),
    );
    expect(custody.get(alone)?.deletedAt).toBeDefined();
    expect(custody.get(left)?.deletedAt).toBeUndefined();
    await heir.provider.acceptOwnership(offered);
    expect((await heir.provider.getStation(offered))?.ownerUid).toBe(heir.uid);
    await admin.provider.restoreStation(alone);
    await admin.provider.offerOwnership(alone, heir.uid);
    await heir.provider.acceptOwnership(alone);
    expect((await heir.provider.listMyStations()).items).toHaveLength(2);
  });
});

describeEmu("device-type catalogue through the provider (spec 0098)", () => {
  const typeOf = (id: string, authorUid: string): v2.DeviceType =>
    v2.DeviceTypeSchema.parse({
      ...v2.MUNRA,
      id,
      version: 1,
      status: "draft",
      authorUid,
      createdAt: Date.now() - 1000,
    });

  it("moves, labels, lists and keeps feedback as each identity may", async () => {
    const author = await newActor();
    const other = await newActor();
    const admin = await newActor();
    await seedFirestore(`admins/${admin.uid}`, {
      uid: admin.uid,
      addedBy: admin.uid,
      addedAt: Date.now() - 1000,
    });
    const id = `cat${Date.now().toString(36)}`;
    await author.provider.publishDeviceType(typeOf(id, author.uid));

    expect(await author.provider.amIAdmin()).toBe(false);
    expect(await admin.provider.amIAdmin()).toBe(true);
    expect((await other.provider.listDeviceTypes()).items.some((t) => t.id === id)).toBe(false);

    await author.provider.setDeviceTypeStatus(id, "community"); // with its audit entry, one batch
    const authorList = (await author.provider.listDeviceTypes()).items.filter((t) => t.id === id);
    expect(authorList).toHaveLength(1); // matched by both queries, listed once
    expect((await other.provider.listDeviceTypes()).items.some((t) => t.id === id)).toBe(true);
    await expect(author.provider.setDeviceTypeStatus(id, "verified")).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(author.provider.setDeviceTypeLabels(id, ["deprecated"])).rejects.toMatchObject({
      code: "permission-denied",
    });

    const fid = v2.DeviceTypeFeedbackSchema.shape.id.parse(`fb${Date.now().toString(36)}`);
    await other.provider.addDeviceTypeFeedback({
      schemaVersion: 2,
      id: fid,
      typeId: id,
      authorUid: other.uid,
      kind: "report",
      body: "Pressure is in hPa, not Pa.",
      resolved: false,
      createdAt: Date.now(),
    });
    await expect(other.provider.resolveDeviceTypeFeedback(id, fid)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await author.provider.resolveDeviceTypeFeedback(id, fid);
    const thread = (await admin.provider.listDeviceTypeFeedback(id)).items;
    expect(thread.map((f) => [f.id, f.resolved])).toEqual([[fid, true]]);

    await admin.provider.setDeviceTypeLabels(id, ["needsReview"]);
    await admin.provider.setDeviceTypeStatus(id, "verified");
    expect(await other.provider.getDeviceType(id)).toMatchObject({
      status: "verified",
      labels: ["needsReview"],
    });
  });
});

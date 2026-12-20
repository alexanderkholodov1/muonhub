/**
 * Demo data for local development (`pnpm --filter @muonhub/web dev:local`): the Demo account gets a
 * station with a MuNRa device and a stream holding the last 24 hours, produced by the virtual
 * detector and turned into minutes by the agent's own framer, parser and aggregator, so the
 * dashboard shows what the agent would upload. Synthetic data, emulators only.
 *
 * The Demo account is also made an admin (spec 0099), so the admin area can be reviewed locally.
 *
 * Runs only when MUONHUB_DEMO_SEED=1 and the emulators are up; never in CI.
 * The dead time is 36 ms per event, the mean measured on the laboratory detector (2026-12-07).
 */
import { describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { preset, renderDeviceLines, simulate } from "@muonhub/simulator";
import { MinuteAggregator } from "./aggregation/aggregator.js";
import { LineFramer } from "./framing/framer.js";
import { createParser } from "./parsing/parser.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const firestoreHost = process.env["FIRESTORE_EMULATOR_HOST"];
const databaseHost = process.env["FIREBASE_DATABASE_EMULATOR_HOST"];
const enabled =
  process.env["MUONHUB_DEMO_SEED"] === "1" && Boolean(authHost && firestoreHost && databaseHost);

const PROJECT = "demo-muonhub";
const DB_NS = `${PROJECT}-default-rtdb`;
const MINUTE = 60_000;
const HOURS = 24;
const DEMO = { email: "demo@muonhub.test", password: "demo-muonhub" };

const hostPort = (value: string | undefined): { host: string; port: number } => {
  const [host, port] = (value ?? "127.0.0.1:0").split(":");
  return { host: host ?? "127.0.0.1", port: Number(port) };
};

describe.skipIf(!enabled)("demo seed", () => {
  it("gives the Demo account a MuNRa stream with 24 hours of minutes", async () => {
    const provider = dp.createFirebaseProviderV2({
      apiKey: "demo-api-key",
      projectId: PROJECT,
      databaseURL: `https://${DB_NS}.firebaseio.com`,
      appName: `demo-seed-${Date.now()}`,
      emulators: {
        auth: `http://${authHost ?? ""}`,
        firestore: hostPort(firestoreHost),
        database: hostPort(databaseHost),
      },
    });
    let uid: string;
    try {
      uid = (await provider.signInWithEmail(DEMO.email, DEMO.password)).uid;
    } catch {
      uid = (await provider.createAccount(DEMO.email, DEMO.password)).uid;
    }
    if ((await provider.getUser(uid)) === null) {
      await provider.createUserProfile({
        schemaVersion: 2,
        uid,
        email: DEMO.email,
        username: "demo",
        displayName: "Demo",
        createdAt: Date.now(),
      });
    }
    // The Demo account is an admin, so the admin area (spec 0099) can be reviewed locally. The rules
    // let only an admin make one; the emulator's `Bearer owner` access writes the first, as the
    // Firebase console would in a real project.
    const adminWrite = await fetch(
      `http://${firestoreHost ?? ""}/v1/projects/${PROJECT}/databases/(default)/documents/admins/${uid}`,
      {
        method: "PATCH",
        headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            uid: { stringValue: uid },
            addedBy: { stringValue: uid },
            addedAt: { integerValue: String(Date.now()) },
          },
        }),
      },
    );
    expect(adminWrite.ok).toBe(true);
    expect(await provider.amIAdmin()).toBe(true);

    if ((await provider.listMyStations()).items.length > 0) return; // already seeded

    const now = Date.now();
    const end = Math.floor(now / MINUTE) * MINUTE;
    const start = end - HOURS * 3_600_000;
    const stationId = dp.newStationId();
    const deviceId = `demo-munra-${now}`;
    const streamId = dp.newStreamId();
    await provider.createStation(
      v2.StationSchema.parse({
        schemaVersion: 2,
        id: stationId,
        name: "Demo station (virtual detector)",
        ownerUid: uid,
        location: { lat: -0.196, lon: -78.435, altitudeM: 2400, city: "Quito", countryCode: "EC" },
        publicPrecision: "city",
        visibility: "public",
        timezone: "America/Guayaquil",
        createdAt: now,
        updatedAt: now,
      }),
    );
    await provider.createDevice(
      v2.DeviceSchema.parse({
        schemaVersion: 2,
        id: deviceId,
        label: "Virtual CosmicWatch (MuNRa)",
        ownerUid: uid,
        stationId,
        deviceType: { id: v2.MUNRA.id, version: v2.MUNRA.version },
        geometry: {
          activeAreaCm2: 25,
          thicknessCm: 1,
          material: "EJ-200",
          orientation: "horizontal",
        },
        status: "active",
        createdAt: now,
      }),
    );
    await provider.createStream({
      schemaVersion: 2,
      id: streamId,
      ownerUid: uid,
      stationId,
      deviceId,
      status: "active",
      createdAt: now,
    });
    await provider.refreshPublicProjection(stationId);
    // Historical data: back-date the stream's access mirror, as the rehearsal does (emulator only).
    const since = await fetch(
      `http://${databaseHost ?? ""}/streamStation/${streamId}/since.json?ns=${DB_NS}`,
      {
        method: "PUT",
        headers: { Authorization: "Bearer owner" },
        body: JSON.stringify(start - MINUTE),
      },
    );
    expect(since.ok).toBe(true);

    // Virtual detector → framer → parser → aggregator: the agent's own path from bytes to minutes.
    const scenario = preset("usfq-cosmicwatch-munra", {
      startMs: start - MINUTE,
      durationMs: HOURS * 3_600_000 + MINUTE,
      seed: 20261218,
    });
    const device = scenario.devices[0];
    if (device === undefined) throw new Error("preset without a device");
    const sim = simulate({ ...scenario, devices: [{ ...device, deadTimeUs: 36_000 }] });
    const framer = new LineFramer({ recordMarker: v2.MUNRA.parser.recordMarker });
    const parser = createParser(v2.MUNRA);
    const aggregator = new MinuteAggregator({ deviceType: v2.MUNRA });
    const sessionId = `demo-session-${now}`;
    aggregator.startSession(sessionId);
    const minutes: v2.MinuteRecord[] = [];
    for (const chunk of renderDeviceLines(sim)) {
      for (const line of framer.push(chunk.bytes, chunk.hostReceivedAtMs, "0")) {
        const parsed = parser.parse(line.text);
        if (parsed.kind !== "event") continue;
        for (const out of aggregator.add(chunk.hostReceivedAtMs, parsed.event)) {
          if (out.kind === "minute" && out.record.ts < end) minutes.push(out.record);
        }
      }
    }
    aggregator.end();
    await provider.startSession({
      schemaVersion: 2,
      id: sessionId,
      streamId,
      startedAt: start - MINUTE,
      agentVersion: "demo-seed (virtual detector)",
      deviceTypeVersion: v2.MUNRA.version,
      timeProvenance: { source: "none", offsetMs: 0, measuredAt: now },
      counters: {
        completeMinutes: minutes.length,
        discardedPartialMinutes: 2,
        quarantinedLines: 0,
        eventIdGaps: 0,
      },
    });
    const written = await provider.writeMinutes(streamId, minutes);
    expect(written.written).toBe(minutes.length);
    expect(minutes.length).toBeGreaterThan(HOURS * 60 - 5);
    expect(minutes.filter((m) => m.liveSource === "counter").length).toBeGreaterThan(
      minutes.length * 0.9,
    );
    await provider.close();
  }, 300_000);
});

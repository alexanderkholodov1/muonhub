/**
 * Spec 0103 CA4, end to end: an editor-account agent imports a 2024 file into a history stream
 * under the real security rules: the stream and its mirror, old minutes, sessions with their
 * import origin, their ends and the day summary are written, and nothing is refused.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { parseConfig } from "../config.js";
import { memoryLogger } from "../log.js";
import { Reporter } from "../reporter.js";
import { AuthManager } from "../sync/auth.js";
import { createMemoryCredentialStore } from "../sync/credentials.js";
import { munraLine } from "../testing/harness.js";
import { runImport } from "./cli.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const firestoreHost = process.env["FIRESTORE_EMULATOR_HOST"];
const databaseHost = process.env["FIREBASE_DATABASE_EMULATOR_HOST"];
const describeEmu = authHost && firestoreHost && databaseHost ? describe : describe.skip;
const PROJECT = "demo-muonhub";
const DB_NS = `${PROJECT}-default-rtdb`;
const hostPort = (value: string | undefined): { host: string; port: number } => {
  const [host, port] = (value ?? "127.0.0.1:0").split(":");
  return { host: host ?? "127.0.0.1", port: Number(port) };
};

let seq = 0;
async function actor(label: string): Promise<{ provider: dp.DataProviderV2; uid: string }> {
  seq += 1;
  const provider = dp.createFirebaseProviderV2({
    apiKey: "fake-api-key",
    projectId: PROJECT,
    databaseURL: `https://${DB_NS}.firebaseio.com`,
    appName: `import-emu-${String(seq)}-${String(Date.now())}`,
    emulators: {
      auth: `http://${authHost ?? ""}`,
      firestore: hostPort(firestoreHost),
      database: hostPort(databaseHost),
    },
  });
  const email = `${label}-${String(Date.now())}-${String(seq)}@example.org`;
  const user = await provider.createAccount(email, "CorrectHorse123!");
  await provider.createUserProfile({
    schemaVersion: 2,
    uid: user.uid,
    displayName: label,
    username: `${label}${Date.now().toString(36)}`.slice(0, 30),
    email,
    createdAt: Date.now(),
  });
  return { provider, uid: user.uid };
}

const START = Date.UTC(2024, 2, 1, 13, 0, 30);
const dir = mkdtempSync(join(tmpdir(), "muonhub-import-emu-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describeEmu("historical import against the emulators (spec 0103 CA4)", () => {
  it("an editor agent imports a 2024 file into a history stream; nothing is refused", async () => {
    const owner = await actor("owner");
    const machine = await actor("machine");
    const stationId = dp.newStationId();
    const now = Date.now();
    await owner.provider.createStation(
      v2.StationSchema.parse({
        schemaVersion: 2,
        id: stationId,
        ownerUid: owner.uid,
        name: "Import test station",
        location: { lat: -0.19, lon: -78.43, altitudeM: 2850, city: "Quito", countryCode: "EC" },
        publicPrecision: "city",
        visibility: "private",
        timezone: "America/Guayaquil",
        createdAt: now,
        updatedAt: now,
      }),
    );
    await owner.provider.createDevice(
      v2.DeviceSchema.parse({
        schemaVersion: 2,
        id: "device-import-1",
        ownerUid: owner.uid,
        stationId,
        deviceType: { id: "munra", version: 1 },
        label: "MuNRa",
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
    await owner.provider.addMember(stationId, machine.uid, "editor");

    const file = join(dir, "lab.log");
    writeFileSync(
      file,
      Array.from(
        { length: 300 },
        (_, i) =>
          `${new Date(START + i * 1000).toISOString()}\t${munraLine(i + 1, 5000 + i * 1000).trimEnd()}`,
      ).join("\n"),
    );
    const auth = new AuthManager(
      machine.provider,
      null,
      createMemoryCredentialStore(),
      new Reporter(memoryLogger()),
    );
    auth.start();
    for (let i = 0; i < 100 && !auth.isSignedIn(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(auth.isSignedIn()).toBe(true);
    const out: string[] = [];
    const code = await runImport(
      { file, dryRun: false },
      {
        config: parseConfig({
          stateDir: dir,
          source: { kind: "virtual", preset: "munra" },
          binding: { streamId: dp.newStreamId(), stationId, deviceId: "device-import-1" },
        }),
        print: (l) => out.push(l),
        provider: machine.provider,
        auth,
        sleep: () => new Promise((r) => setTimeout(r, 50)),
      },
    );
    expect(out.join("\n")).toMatch(/done: 4 minutes/);
    expect(code).toBe(0);

    const streams = await owner.provider.listStreams(stationId);
    const history = streams.items.find((s) => s.origin === "import");
    expect(history).toBeDefined();
    const id = history!.id;
    const minutes = await owner.provider.readMinutes(id, { fromTs: 0, toTs: now });
    expect(minutes.items.map((m) => m.n)).toEqual([60, 60, 60, 60]);
    const summary = await owner.provider.getDaySummary(id, "2024-03-01");
    expect(Object.keys(summary?.hours ?? {})).toEqual(["13"]);
    const sessionId = minutes.items[0]!.sessionId;
    const session = await owner.provider.getSession(id, sessionId);
    expect(session?.importOrigin).toMatchObject({ format: "agent-mirror", anchor: "line" });
    expect(session?.endedAt).toBeDefined();
  });
});

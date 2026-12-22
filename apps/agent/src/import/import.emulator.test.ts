/**
 * Spec 0103 CA4, end to end: an editor-account agent imports a 2024 file into a history stream
 * under the real security rules: the stream and its mirror, old minutes, sessions with their
 * import origin, their ends and the day summary are written, and nothing is refused.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

    // Spec 0111: a v5 export through the same command; interrupted, resumed, then repeated.
    const m0 = Date.UTC(2025, 0, 10, 12, 0) / 1000;
    const v5 = join(dir, "v5.json");
    const minutesOf = (n: number, ec: number): object =>
      Object.fromEntries(
        Array.from({ length: n }, (_, i) => [
          String(m0 + i * 60),
          { ec, cc: 0, sm: 2.4, sn: 0.3, sx: 90, tp: 21.5, pr: 76719 },
        ]),
      );
    writeFileSync(
      v5,
      JSON.stringify({
        profiles: {
          lab: {
            sessions: {
              [`session_${String(m0 * 1000 - 20_000)}`]: { minutes: minutesOf(70, 90) },
              "20250110_070000": { minutes: minutesOf(75, 50), status: "completed" },
            },
          },
        },
      }),
    );
    const again = async (provider: dp.DataProviderV2): Promise<{ code: number; text: string }> => {
      const lines: string[] = [];
      const result = await runImport(
        { file: v5, dryRun: false, v5Profile: "lab" },
        {
          config: parseConfig({
            stateDir: dir,
            source: { kind: "virtual", preset: "munra" },
            binding: { streamId: dp.newStreamId(), stationId, deviceId: "device-import-1" },
          }),
          print: (l) => lines.push(l),
          provider,
          auth,
          sleep: () => {
            throw new Error("interrupted");
          },
        },
      ).catch((e: unknown) => {
        lines.push(String(e));
        return -9;
      });
      return { code: result, text: lines.join("\n") };
    };
    // Every pass that leaves something pending is cut; each run resumes the same staging.
    let last = await again(machine.provider);
    for (let i = 0; i < 10 && last.code === -9; i++) {
      await new Promise((r) => setTimeout(r, 100));
      last = await again(machine.provider);
    }
    expect(last).toMatchObject({ code: 0 });
    const v5Stream = (await owner.provider.listStreams(stationId)).items.find(
      (s) => s.origin === "import" && s.id !== id,
    )!.id;
    const copied = await owner.provider.readMinutes(v5Stream, { fromTs: 0, toTs: now });
    // 70 recorded live, and 71-74 of the uploaded file: 70-73 (the last one touches the end).
    expect(copied.items.map((m) => m.n)).toEqual([
      ...(Array(70).fill(90) as number[]),
      ...(Array(4).fill(50) as number[]),
    ]);
    expect(copied.items[0]).toMatchObject({ pressureHpa: 767.19, liveSource: "nominal" });
    const day = await owner.provider.getDaySummary(v5Stream, "2025-01-10");
    expect(v2.hourOf(day!, 12)).toMatchObject({ completeMinutes: 60, n: 5400 });
    const uploaded = await owner.provider.getSession(v5Stream, copied.items.at(-1)!.sessionId);
    expect(uploaded?.importOrigin).toMatchObject({ format: "v5-export", anchor: "unknown" });
    // The same history in a later export, on a machine that never saw the first one.
    rmSync(join(dir, "imports"), { recursive: true, force: true });
    writeFileSync(v5, `${readFileSync(v5, "utf8")}\n`);
    expect((await again(machine.provider)).text).toMatch(/already imported/);
    expect((await owner.provider.listStreams(stationId)).items).toHaveLength(
      streams.items.length + 1,
    );
  }, 60_000);
});

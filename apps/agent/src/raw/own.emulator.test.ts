/**
 * Spec 0109 CA1: the agent connects a separate project, survives a restart, and puts pieces there.
 * The shipped rules run on a second project id of the same emulators.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPiece } from "./uploader.js";
import { loadOwnStorage, runOwnStorage } from "./own.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const fsHost = process.env["FIRESTORE_EMULATOR_HOST"];
const describeEmu = authHost !== undefined && fsHost !== undefined ? describe : describe.skip;
const PROJECT = `demo-own-${Date.now().toString(36)}`;
const KEY = "fake-api-key";

describeEmu("own project", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "own-storage-"));
  const [host = "", port = ""] = (fsHost ?? "").split(":");
  const config = {
    stateDir,
    firebase: {
      apiKey: KEY,
      projectId: "demo-muonhub",
      databaseURL: "https://demo-muonhub.firebaseio.com",
      emulators: { auth: `http://${authHost ?? ""}`, firestore: { host, port: Number(port) } },
    },
  };
  const email = `me-${Date.now().toString(36)}@example.org`;
  let uid = "";
  const rules = async (allowed: string): Promise<void> => {
    const content = readFileSync(
      new URL("../../../../infra/firebase/own-storage.rules", import.meta.url),
      "utf8",
    ).replace("['YOUR_USER_ID']", `['${allowed}']`);
    const res = await fetch(
      `http://${fsHost ?? ""}/emulator/v1/projects/${PROJECT}:securityRules`,
      {
        method: "PUT",
        body: JSON.stringify({ rules: { files: [{ name: "own.rules", content }] } }),
      },
    );
    expect(res.ok).toBe(true);
  };

  beforeAll(async () => {
    const res = await fetch(
      `http://${authHost ?? ""}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password: "password123", returnSecureToken: true }),
      },
    );
    uid = ((await res.json()) as { localId: string }).localId;
  });
  afterAll(() => {
    rmSync(stateDir, { recursive: true, force: true });
  });

  it("refuses an account the rules do not name, then connects, uploads and never duplicates", async () => {
    const said: string[] = [];
    const run = (args: string[], password = "password123") =>
      runOwnStorage(args, {
        config,
        print: (l) => void said.push(l),
        password: () => Promise.resolve(password),
      });
    const connect = ["connect", "--project", PROJECT, "--api-key", KEY, "--email", email];
    await rules("somebody-else");
    expect(await run(connect)).toBe(1);
    expect(said.at(-1)).toContain(uid);
    expect(loadOwnStorage(config)).toBeNull();
    expect(await run(connect, "wrong")).toBe(1);

    await rules(uid);
    expect(await run(connect)).toBe(0);
    expect(readFileSync(join(stateDir, "own-storage.json"), "utf8")).not.toContain("password");

    const ts = Date.now() - 60_000;
    const piece = await buildPiece(
      "sNewR2eYp7LdK4uVx9TbHa",
      [1, 2].map((id) => ({
        id,
        deviceId: "dev1",
        sessionId: "s1",
        hostTs: ts + id,
        monotonicNs: "0",
        text: `${String(id)}\t91`,
        byteLength: 4,
        flags: 0,
      })),
      Date.now(),
    );
    // As after a restart: a new connection from the saved session.
    const own = loadOwnStorage(config);
    expect(await own?.putRawPiece(piece)).toBe("stored");
    expect(await own?.putRawPiece(piece)).toBe("duplicate");
    expect(await run(["disconnect"])).toBe(0);
    expect(loadOwnStorage(config)).toBeNull();
  });
});

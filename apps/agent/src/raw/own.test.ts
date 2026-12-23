/** A damaged link file (spec 0109): recording goes on; only the complete copy waits. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadOwnStorage, runOwnStorage } from "./own.js";
import { buildPiece } from "./uploader.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("own storage with a damaged link file", () => {
  it("never stops the agent, never falls back to MuonHub, and says how to repair it", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "own-bad-"));
    dirs.push(stateDir);
    writeFileSync(join(stateDir, "own-storage.json"), '{"apiKey": "fake-');
    const own = loadOwnStorage({ stateDir });
    expect(own).not.toBeNull();
    const line = { id: 1, sessionId: "s", hostTs: 1000, text: "x" };
    const piece = await buildPiece("abcdefghijklmnopqrst", [line] as never, 2000);
    await expect(own?.putRawPiece(piece)).rejects.toThrow(/connect it again/);

    const said: string[] = [];
    const print = (l: string): void => void said.push(l);
    expect(await runOwnStorage(["status"], { config: { stateDir }, print })).toBe(1);
    expect(said.join()).toContain("connect it again");
    expect(await runOwnStorage(["disconnect"], { config: { stateDir }, print })).toBe(0);
    expect(loadOwnStorage({ stateDir })).toBeNull();
  });
});

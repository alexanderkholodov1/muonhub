/** Spec 0112 CA1, CA2: nothing stored is forgotten; a damaged backup is refused. */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generateX25519Identity, identityToRecipient } from "age-encryption";
import {
  COLLECTIONS,
  NODES,
  NOT_KEPT,
  SERIES_NODES,
  checkBackup,
  writeBackup,
  type BackupLine,
} from "./backup.js";

const infra = join(import.meta.dirname, "../../../infra/firebase");
const dir = mkdtempSync(join(tmpdir(), "muonhub-backup-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("what a backup holds", () => {
  it("covers every collection and node the security rules name", () => {
    const rules = readFileSync(join(infra, "firestore.rules"), "utf8");
    const named = [...rules.matchAll(/^\s*match (\/\S+) \{/gm)].flatMap(([, path]) =>
      [...path!.matchAll(/\/([a-zA-Z]+)\/\{/g)].map((m) => m[1]!),
    );
    expect([...new Set(named)].filter((n) => n !== "databases").sort()).toEqual([...COLLECTIONS]);
    const rt = JSON.parse(readFileSync(join(infra, "database.rules.json"), "utf8")) as {
      rules: Record<string, unknown>;
    };
    expect(
      Object.keys(rt.rules)
        .filter((k) => !k.startsWith("."))
        .sort(),
    ).toEqual([...NODES, ...SERIES_NODES, ...NOT_KEPT].sort());
  });
});

async function* some(end = true): AsyncGenerator<BackupLine> {
  yield { k: "start", v: 1, at: 5, project: "p" };
  for (let i = 0; i < 3000; i++) yield { k: "fs", p: `stations/s${String(i)}`, d: { name: "Ñ" } };
  if (end) yield { k: "end", counts: { "fs/stations": 3000 } };
}

describe("the encrypted file", () => {
  it("opens with its key only, and refuses any change or a missing end", async () => {
    const key = await generateX25519Identity();
    const file = join(dir, "a.age");
    await writeBackup(some(), [await identityToRecipient(key)], file);
    expect(readFileSync(file).includes("stations")).toBe(false);
    expect(await checkBackup(file, key)).toEqual({
      at: 5,
      project: "p",
      counts: { "fs/stations": 3000 },
    });
    await expect(checkBackup(file, await generateX25519Identity())).rejects.toThrow();
    const bytes = readFileSync(file);
    writeFileSync(join(dir, "cut.age"), bytes.subarray(0, bytes.length - 200));
    await expect(checkBackup(join(dir, "cut.age"), key)).rejects.toThrow();
    bytes[bytes.length - 100]! ^= 1;
    writeFileSync(join(dir, "changed.age"), bytes);
    await expect(checkBackup(join(dir, "changed.age"), key)).rejects.toThrow();
    // An interrupted reading leaves no file that looks like a backup.
    await expect(
      writeBackup(some(false), [await identityToRecipient(key)], join(dir, "b.age")),
    ).rejects.toThrow(/end/);
    expect(readdirSync(dir).filter((f) => f.startsWith("b."))).toEqual([]);
  });
});

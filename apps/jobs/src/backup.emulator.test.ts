/** Spec 0112 CA3: the restore drill. What comes back is what was there. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generateX25519Identity, identityToRecipient } from "age-encryption";
import { deleteApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { FieldValue, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { readAll, restoreBackup, writeBackup, type BackupLine } from "./backup.js";
import { connect } from "./store.js";

const on =
  process.env["FIRESTORE_EMULATOR_HOST"] !== undefined &&
  process.env["FIREBASE_AUTH_EMULATOR_HOST"] !== undefined;
const dir = mkdtempSync(join(tmpdir(), "muonhub-drill-"));
const apps: App[] = [];
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await Promise.all(apps.map((a) => deleteApp(a)));
});

const tag = Date.now().toString(36);
const project = (name: string): App => {
  const id = `demo-${name}-${tag}`;
  const app = connect({ projectId: id, databaseURL: `https://${id}.firebaseio.com` }, id);
  apps.push(app);
  return app;
};
const all = async (app: App): Promise<BackupLine[]> => {
  const out: BackupLine[] = [];
  for await (const l of readAll(app, "p", 1)) out.push(l);
  return out;
};

describe.skipIf(!on)("restore drill", () => {
  it("restores documents, bytes, minutes and accounts into an empty project, and only there", async () => {
    const [from, to] = [project("from"), project("to")];
    const fs = getFirestore(from);
    const db = getDatabase(from);
    await getAuth(from).createUser({ uid: "u1", email: `${tag}@example.org` });
    const writer = fs.bulkWriter();
    // More than one page of documents and of minutes.
    for (let i = 0; i < 620; i++)
      void writer.create(fs.doc(`streams/s1/days/d${String(i)}`), {
        i,
        half: i / 2,
        deep: { a: [1, null] },
      });
    void writer.create(fs.doc("stations/a/members/u1"), { uid: "u1" });
    void writer.create(fs.doc("streams/s1/raw/p1/contents/v1"), { data: Buffer.from([0, 255, 7]) });
    // What a person can write in their own documents with any client.
    void writer.create(fs.doc("users/odd"), {
      when: new Timestamp(1_767_225_600, 123_456_000),
      where: new GeoPoint(-0.2, -78.5),
      ref: fs.doc("stations/a"),
      numbers: [NaN, Infinity, -Infinity, -0, 1.5],
      vector: FieldValue.vector([1, 2.5]),
      nested: { bytes: Buffer.from([0, 255]), list: [{ at: new Timestamp(1, 0) }] },
      $t: "time",
      map: { $t: "bytes", v: "not bytes" },
    });
    await writer.close();
    // Recordings of the largest size, back to back: more than one request can carry.
    for (let i = 0; i < 15; i++)
      await fs
        .doc(`streams/s1/raw/big${String(i)}/contents/v1`)
        .set({ data: Buffer.alloc(900_000, i) });
    await db.ref("streamStation/s1").set({ stationId: "a", since: 5 });
    await db
      .ref("minutes/s1")
      .set(
        Object.fromEntries(
          Array.from({ length: 2500 }, (_, i) => [
            String(1_767_225_600_000 + i * 60_000),
            { n: i },
          ]),
        ),
      );
    await db.ref("live/s1/x").set({ t: 1 });

    const key = await generateX25519Identity();
    const file = join(dir, "backup.age");
    const counts = await writeBackup(readAll(from, "p", 1), [await identityToRecipient(key)], file);
    expect(counts).toMatchObject({ user: 1, "fs/days": 620, "fs/contents": 16, "rt/minutes": 2 });

    await restoreBackup(to, file, key);
    expect(await all(to)).toEqual(await all(from));
    const bytes = (await getFirestore(to).doc("streams/s1/raw/p1/contents/v1").get()).get(
      "data",
    ) as Buffer;
    expect([...bytes]).toEqual([0, 255, 7]);
    const odd = (await getFirestore(to).doc("users/odd").get()).data()!;
    expect(odd["when"]).toEqual(new Timestamp(1_767_225_600, 123_456_000));
    expect(odd["where"]).toEqual(new GeoPoint(-0.2, -78.5));
    expect((odd["ref"] as { path: string }).path).toBe("stations/a");
    expect(odd["numbers"]).toEqual([NaN, Infinity, -Infinity, -0, 1.5]);
    expect((odd["vector"] as { toArray(): number[] }).toArray()).toEqual([1, 2.5]);
    expect([...(odd["nested"] as { bytes: Buffer }).bytes]).toEqual([0, 255]);
    expect(odd["$t"]).toBe("time");
    expect(odd["map"]).toEqual({ $t: "bytes", v: "not bytes" });
    await expect(restoreBackup(to, file, key)).rejects.toThrow(/not empty/);
  }, 60_000);
});

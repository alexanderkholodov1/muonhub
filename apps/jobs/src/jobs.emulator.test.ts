/**
 * Spec 0105 CA3, against the emulators: the silence job in dry run writes nothing; with `--apply`
 * it tells the owner once; a rerun, even after the owner deleted it, adds none; the owner reads,
 * marks read and deletes it through the data provider under the real rules.
 */
import { afterAll, describe, expect, it } from "vitest";
import { deleteApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { getFirestore } from "firebase-admin/firestore";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { runPurge, runSilence } from "./jobs.js";
import { adminStore, connect } from "./store.js";

const authHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"];
const firestoreHost = process.env["FIRESTORE_EMULATOR_HOST"];
const databaseHost = process.env["FIREBASE_DATABASE_EMULATOR_HOST"];
const describeEmu = authHost && firestoreHost && databaseHost ? describe : describe.skip;
const PROJECT = "demo-muonhub";
const DATABASE_URL = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const hostPort = (value: string | undefined): { host: string; port: number } => {
  const [host, port] = (value ?? "127.0.0.1:0").split(":");
  return { host: host ?? "127.0.0.1", port: Number(port) };
};

const app =
  describeEmu === describe
    ? connect({ projectId: PROJECT, databaseURL: DATABASE_URL }, `jobs-emu-${String(Date.now())}`)
    : null;
afterAll(async () => {
  if (app !== null) await deleteApp(app);
});

describeEmu("silence job against the emulators (spec 0105 CA3)", () => {
  it("tells the owner once; dry run, rerun and a deleted notification add nothing", async () => {
    const provider = dp.createFirebaseProviderV2({
      apiKey: "fake-api-key",
      projectId: PROJECT,
      databaseURL: DATABASE_URL,
      appName: `jobs-owner-${String(Date.now())}`,
      emulators: {
        auth: `http://${authHost ?? ""}`,
        firestore: hostPort(firestoreHost),
        database: hostPort(databaseHost),
      },
    });
    const owner = await provider.createAccount(
      `jobs-${String(Date.now())}@example.org`,
      "CorrectHorse123!",
    );
    const now = Date.now();
    const streamId = dp.newStationId();
    const stream = v2.StreamSchema.parse({
      schemaVersion: 2,
      id: streamId,
      // Who created it; the station changed hands since.
      ownerUid: "formerOwner",
      stationId: dp.newStationId(),
      deviceId: "dev1",
      status: "active",
      createdAt: now - 86_400_000,
    });
    // Seeded with the jobs' own identity (the rules do not apply to it).
    await getFirestore(app!).doc(`streams/${streamId}`).set(stream);
    await getFirestore(app!).doc(`stations/${stream.stationId}`).set({ ownerUid: owner.uid });
    const lastMinute = Math.floor((now - 30 * 60_000) / 60_000) * 60_000;
    await getDatabase(app!)
      .ref(`status/${streamId}`)
      .set({ lastSeenAt: now, agentOnline: true, lastMinuteTs: lastMinute });

    const store = adminStore(app!);
    const o = { now, log: () => undefined };
    const mine = async () =>
      (await provider.listMyNotifications()).items.filter(
        (n) => n.kind === "silence" && n.streamId === streamId,
      );

    await runSilence(store, { ...o, apply: false });
    expect(await mine()).toHaveLength(0);

    await runSilence(store, { ...o, apply: true });
    const [told] = await mine();
    expect(told).toMatchObject({ kind: "silence", since: lastMinute });
    await provider.markNotificationRead(told!.id);
    await provider.markNotificationRead(told!.id); // already read: a no-op, not an error
    expect((await mine())[0]?.readAt).toBeTypeOf("number");

    await runSilence(store, { ...o, apply: true });
    expect(await mine()).toHaveLength(1);
    await provider.deleteNotification(told!.id);
    await runSilence(store, { ...o, apply: true });
    expect(await mine()).toHaveLength(0);
    await provider.close();
  });
});

describeEmu("purge job against the emulators (spec 0106 CA5)", () => {
  it("removes only stations past the window, and nothing in a dry run", async () => {
    const fs = getFirestore(app!);
    const db = getDatabase(app!);
    const now = Date.now();
    const plant = async (deletedAt?: number) => {
      const [station, stream] = [dp.newStationId(), dp.newStationId()];
      await fs
        .doc(`stations/${station}`)
        .set({ name: "S", ...(deletedAt === undefined ? {} : { deletedAt }) });
      await fs.doc(`stations/${station}/members/m1`).set({ uid: "m1" });
      await fs.doc(`streams/${stream}`).set({ stationId: station });
      await fs.doc(`streams/${stream}/days/2026-01-01`).set({ day: "2026-01-01" });
      await fs.doc(`devices/dev-${station}`).set({ stationId: station });
      await db.ref(`minutes/${stream}/1`).set({ n: 1 });
      await db.ref(`stationAccess/${station}`).set({ ownerUid: v2.CUSTODY_UID, public: false });
      return { station, stream };
    };
    const day = 86_400_000;
    const [due, recent, alive] = [
      await plant(now - 31 * day),
      await plant(now - 29 * day),
      await plant(),
    ];
    const present = async (p: { station: string; stream: string }) => [
      (await fs.doc(`stations/${p.station}`).get()).exists,
      (await fs.doc(`stations/${p.station}/members/m1`).get()).exists,
      (await fs.doc(`streams/${p.stream}/days/2026-01-01`).get()).exists,
      (await fs.doc(`devices/dev-${p.station}`).get()).exists,
      (await db.ref(`minutes/${p.stream}`).get()).exists(),
    ];
    const store = adminStore(app!);
    const o = { now, log: () => undefined };
    await runPurge(store, { ...o, apply: false });
    expect(await present(due)).toEqual([true, true, true, true, true]);
    expect(await runPurge(store, { ...o, apply: true })).toBe(1);
    expect(await present(due)).toEqual([false, false, false, false, false]);
    expect((await db.ref(`stationAccess/${due.station}`).get()).exists()).toBe(true);
    for (const kept of [recent, alive])
      expect(await present(kept)).toEqual([true, true, true, true, true]);
  });

  it("gives back the access that Firestore says, and touches nothing that is right", async () => {
    const fs = getFirestore(app!);
    const db = getDatabase(app!);
    const [stolen, right, deleted] = [dp.newStationId(), dp.newStationId(), dp.newStationId()];
    const set = async (id: string, extra: object, access: object) => {
      await fs.doc(`stations/${id}`).set({ ownerUid: "owner1", visibility: "private", ...extra });
      await db.ref(`stationAccess/${id}`).set(access);
    };
    await set(stolen, {}, { ownerUid: "thief", public: true });
    await fs.doc(`stations/${stolen}/members/e1`).set({ uid: "e1", role: "editor" });
    await set(right, { visibility: "public" }, { ownerUid: "owner1", public: true });
    await set(deleted, { deletedAt: 5 }, { ownerUid: "owner1", public: false });
    const store = adminStore(app!);
    const mine = (lines: string[]) =>
      lines.filter((l) => [stolen, right, deleted].some((id) => l.includes(id))).sort();
    const found = mine(await store.repairAccess(false));
    expect(found).toEqual(
      [
        `station ${stolen}: ownerUid, public, editors`,
        `station ${deleted}: ownerUid, pendingOwner`,
      ].sort(),
    );
    expect(mine(await store.repairAccess(true))).toEqual(found);
    expect((await db.ref(`stationAccess/${stolen}`).get()).val()).toEqual({
      ownerUid: "owner1",
      public: false,
      editors: { e1: true },
    });
    expect((await db.ref(`stationAccess/${deleted}`).get()).val()).toEqual({
      ownerUid: v2.CUSTODY_UID,
      pendingOwner: "owner1",
      public: false,
    });
    expect(mine(await store.repairAccess(false))).toEqual([]);
  });

  it("frees ids nobody's station has, keeps those of removed stations, and counts odd administrators", async () => {
    const fs = getFirestore(app!);
    const db = getDatabase(app!);
    const [real, squatted, removed] = [dp.newStationId(), dp.newStationId(), dp.newStationId()];
    const [realStream, loose, old] = [dp.newStationId(), dp.newStationId(), dp.newStationId()];
    await fs.doc(`stations/${real}`).set({ ownerUid: "owner1", visibility: "private" });
    await fs.doc(`streams/${realStream}`).set({ stationId: real });
    await db.ref(`stationAccess/${real}`).set({ ownerUid: "owner1", public: false });
    await db.ref(`stationAccess/${squatted}`).set({ ownerUid: "someone", public: true });
    await db.ref(`stationAccess/${removed}`).set({ ownerUid: v2.CUSTODY_UID, public: false });
    await db.ref(`streamStation/${realStream}`).set({ stationId: real, since: 1 });
    await db.ref(`streamStation/${loose}`).set({ stationId: squatted, since: 1 });
    await db.ref(`streamStation/${old}`).set({ stationId: removed, since: 1 });
    const store = adminStore(app!);
    const ids = [real, squatted, removed, realStream, loose, old];
    const mine = (paths: string[]) => paths.filter((p) => ids.some((id) => p.endsWith(id))).sort();
    const expected = [`stationAccess/${squatted}`, `streamStation/${loose}`].sort();
    expect(mine(await store.orphanAccess(false))).toEqual(expected);
    expect(mine(await store.orphanAccess(true))).toEqual(expected);
    expect(mine(await store.orphanAccess(false))).toEqual([]);
    expect((await db.ref(`streamStation/${old}`).get()).exists()).toBe(true);

    const before = await store.adminMismatch();
    await db.ref(`admins/only-${real}`).set(true);
    expect(await store.adminMismatch()).toBe(before + 1);
    await db.ref(`admins/only-${real}`).remove();
  });

  it("removes old trash and recounts the space from what is stored (spec 0108 FR9)", async () => {
    const fs = getFirestore(app!);
    const now = Date.now();
    const [station, stream, uid] = [dp.newStationId(), dp.newStationId(), `u${String(now)}`];
    await fs.doc(`stations/${station}`).set({ name: "S", ownerUid: uid });
    await fs.doc(`streams/${stream}`).set({ stationId: station });
    const piece = async (id: string, trashedAt?: number) => {
      const ref = fs.doc(`streams/${stream}/raw/${id}`);
      await ref.set({
        streamId: stream,
        bytes: 100,
        ...(trashedAt === undefined ? {} : { trashedAt }),
      });
      await ref
        .collection("contents")
        .doc("v1")
        .set({ data: Buffer.from("x") });
      return ref;
    };
    const live = await piece("live");
    const recent = await piece("recent", now - 86_400_000);
    const old = await piece("old", now - 31 * 86_400_000);
    await fs
      .doc(`stationStorage/${station}`)
      .set({ payer: "someoneElse", bytes: 7, trashBytes: 200 });
    await runPurge(adminStore(app!), { now, log: () => undefined, apply: true });
    expect((await old.get()).exists).toBe(false);
    expect((await old.collection("contents").get()).size).toBe(0);
    expect((await live.get()).exists && (await recent.get()).exists).toBe(true);
    expect((await fs.doc(`stationStorage/${station}`).get()).data()).toMatchObject({
      payer: uid,
      bytes: 100,
      trashBytes: 100,
    });
    expect((await fs.doc(`storageUse/${uid}`).get()).get("bytes")).toBe(100);
  });
});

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
import { runSilence } from "./jobs.js";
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
      ownerUid: owner.uid,
      stationId: dp.newStationId(),
      deviceId: "dev1",
      status: "active",
      createdAt: now - 86_400_000,
    });
    // Seeded with the jobs' own identity (the rules do not apply to it).
    await getFirestore(app!).doc(`streams/${streamId}`).set(stream);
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

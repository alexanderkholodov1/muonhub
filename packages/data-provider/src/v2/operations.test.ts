import { describe, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";
import { newOperationsId } from "./operations.js";
import { newStationId } from "./public-station.js";
import { T0, station } from "./fixtures.js";

async function setup() {
  const store = new MemoryStore();
  const user = createMemoryProviderV2({ store, now: () => T0 });
  const admin = createMemoryProviderV2({ store, now: () => T0 });
  const u = await user.createAccount("u@example.org", "secret1");
  const x = await admin.createAccount("x@example.org", "secret1");
  store.docs.set(`admins/${x.uid}`, { uid: x.uid, addedBy: x.uid, addedAt: T0 });
  return { store, user, admin, u, x };
}

const reading = (recordedBy: string, over: Partial<v2.UsageReading> = {}): v2.UsageReading => ({
  schemaVersion: 2,
  id: newOperationsId(),
  takenAt: T0,
  source: "console",
  recordedBy,
  values: { rtdbStorageBytes: 1e6 },
  ...over,
});

const announcement = (createdBy: string, over: Partial<v2.Announcement> = {}): v2.Announcement => ({
  schemaVersion: 2,
  id: newOperationsId(),
  text: "Maintenance on Saturday.",
  level: "info",
  startsAt: T0 - 1000,
  endsAt: T0 + 86_400_000,
  createdBy,
  createdAt: T0,
  ...over,
});

describe("operations (memory provider)", () => {
  it("lets only admins add and read usage readings", async () => {
    const { user, admin, u, x } = await setup();
    await expect(user.addUsageReading(reading(u.uid))).rejects.toMatchObject({
      code: "permission-denied",
    });
    await admin.addUsageReading(reading(x.uid, { takenAt: T0 - 10 }));
    await admin.addUsageReading(reading(x.uid, { takenAt: T0 - 20 }));
    const list = await admin.listUsageReadings(0);
    expect(list.items.map((r) => r.takenAt)).toEqual([T0 - 20, T0 - 10]);
    await expect(user.listUsageReadings(0)).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("adds and removes admins with audit entries, and keeps at least one", async () => {
    const { user, admin, u, x } = await setup();
    await expect(admin.removeAdmin(x.uid)).rejects.toMatchObject({ code: "conflict" });
    await admin.addAdmin(u.uid);
    expect(await user.amIAdmin()).toBe(true);
    await user.removeAdmin(x.uid);
    const audit = await user.listAudit({ action: "adminChange" });
    expect(audit.items.map((a) => a.details?.change).sort()).toEqual(["added", "removed"]);
    await expect(admin.listAudit()).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("pages the audit log newest first", async () => {
    const { store, admin, x } = await setup();
    for (let i = 0; i < 3; i++) {
      const id = `audit${i}`;
      store.docs.set(`audit/${id}`, {
        schemaVersion: 2,
        id,
        action: "adminChange",
        actorUid: x.uid,
        targetId: x.uid,
        details: { change: "added" },
        createdAt: T0 + i,
      });
    }
    const first = await admin.listAudit({ limit: 2 });
    expect(first.items.map((a) => a.id)).toEqual(["audit2", "audit1"]);
    const second = await admin.listAudit({ limit: 2, cursor: first.nextCursor });
    expect(second.items.map((a) => a.id)).toEqual(["audit0"]);
    expect(second.nextCursor).toBeNull();
  });

  it("publishes announcements to everyone and ends them without changing the text", async () => {
    const { user, admin, u, x } = await setup();
    await expect(user.createAnnouncement(announcement(u.uid))).rejects.toMatchObject({
      code: "permission-denied",
    });
    const a = announcement(x.uid);
    await admin.createAnnouncement(a);
    expect((await user.listOpenAnnouncements()).items.map((i) => i.id)).toEqual([a.id]);
    await admin.endAnnouncement(a.id);
    expect((await user.listOpenAnnouncements()).items).toEqual([]);
  });

  it("deletes an account with stations: chosen and default fates (spec 0106 FR7)", async () => {
    const { store, user, admin, u, x } = await setup();
    store.plantDoc(`users/${x.uid}`, { uid: x.uid });
    const [alone, shared, offered] = [newStationId(), newStationId(), newStationId()];
    for (const id of [alone, shared, offered])
      await user.createStation(station({ id, ownerUid: u.uid, visibility: "private" }));
    await user.addMember(shared, x.uid, "viewer");
    const plan = await user.accountStations();
    expect(Object.fromEntries(plan.map((p) => [p.station.id, p.suggested]))).toEqual({
      [alone]: "delete",
      [shared]: "custody",
      [offered]: "delete",
    });
    await user.deleteMyAccount({ [offered]: { kind: "offer", toUid: x.uid } });
    expect(user.currentUser()).toBeNull();
    const custody = (await admin.listCustodyStations()).items;
    expect(custody.map((s) => s.id).sort()).toEqual([alone, shared, offered].sort());
    expect(custody.filter((s) => s.deletedAt !== undefined).map((s) => s.id)).toEqual([alone]);
    await admin.acceptOwnership(offered);
    expect((await admin.getStation(offered))?.ownerUid).toBe(x.uid);
    await admin.restoreStation(alone);
    expect((await admin.getStation(alone))?.deletedAt).toBeUndefined();
  });

  it("refuses only the last admin; another admin's account goes, its role included", async () => {
    const { store, user, admin, u, x } = await setup();
    await expect(admin.deleteMyAccount()).rejects.toMatchObject({ code: "conflict" });
    expect(admin.currentUser()?.uid).toBe(x.uid);
    await admin.addAdmin(u.uid);
    await admin.deleteMyAccount();
    expect(admin.currentUser()).toBeNull();
    expect(store.docs.has(`admins/${x.uid}`)).toBe(false);
    expect(await user.amIAdmin()).toBe(true);
  });

  it("deletes the account: memberships, profile, username and sign-in", async () => {
    const { store, user, admin, u, x } = await setup();
    await user.createUserProfile({
      schemaVersion: 2,
      uid: u.uid,
      displayName: "Ana",
      username: "ana",
      email: "u@example.org",
      createdAt: T0,
    });
    const sid = newStationId();
    await admin.createStation(station({ id: sid, ownerUid: x.uid }));
    await admin.addMember(sid, u.uid, "viewer");
    expect((await user.listSharedWithMe()).items).toHaveLength(1);

    await user.deleteMyAccount();
    expect(user.currentUser()).toBeNull();
    expect(store.docs.has(`users/${u.uid}`)).toBe(false);
    expect(store.docs.has("usernames/ana")).toBe(false);
    expect((await admin.listMembers(sid)).items).toEqual([]);
    await expect(user.signInWithEmail("u@example.org", "secret1")).rejects.toMatchObject({
      code: "invalid-credentials",
    });
  });
});

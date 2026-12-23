import { describe, expect, it } from "vitest";
import { v2 } from "@muonhub/shared";
import { createMemoryProviderV2, MemoryStore } from "./memory-provider.js";
import { newCatalogueId } from "./catalogue.js";
import { T0 } from "./fixtures.js";

const typeOf = (id: string, authorUid: string): v2.DeviceType =>
  v2.DeviceTypeSchema.parse({
    ...v2.MUNRA,
    id,
    version: 1,
    status: "draft",
    authorUid,
    createdAt: T0,
  });

async function setup() {
  const store = new MemoryStore();
  const author = createMemoryProviderV2({ store, now: () => T0 });
  const other = createMemoryProviderV2({ store, now: () => T0 });
  const admin = createMemoryProviderV2({ store, now: () => T0 });
  const a = await author.createAccount("a@example.org", "secret1");
  const o = await other.createAccount("o@example.org", "secret1");
  const x = await admin.createAccount("x@example.org", "secret1");
  store.docs.set(`admins/${x.uid}`, { uid: x.uid, addedBy: x.uid, addedAt: T0 });
  await author.publishDeviceType(typeOf("mytype", a.uid));
  return { store, author, other, admin, a, o, x };
}

const feedback = (typeId: string, authorUid: string, over: object = {}): v2.DeviceTypeFeedback => ({
  schemaVersion: 2,
  id: newCatalogueId(),
  typeId,
  authorUid,
  kind: "report",
  body: "Column 4 is in volts.",
  resolved: false,
  createdAt: T0,
  ...over,
});

describe("device-type catalogue (memory provider)", () => {
  it("knows who is an admin", async () => {
    const { author, admin } = await setup();
    expect(await author.amIAdmin()).toBe(false);
    expect(await admin.amIAdmin()).toBe(true);
  });

  it("hides drafts from others and shows community and review types to signed-in users", async () => {
    const { author, other } = await setup();
    expect((await other.listDeviceTypes()).items.map((t) => t.id)).not.toContain("mytype");
    await author.setDeviceTypeStatus("mytype", 1, "community");
    expect((await other.listDeviceTypes()).items.map((t) => t.id)).toContain("mytype");
  });

  it("lets the author publish and ask for review, writing an audit entry each time", async () => {
    const { store, author, a } = await setup();
    await author.setDeviceTypeStatus("mytype", 1, "community");
    await author.setDeviceTypeStatus("mytype", 1, "review");
    expect((await author.getDeviceType("mytype"))?.status).toBe("review");
    const audits = [...store.docs.entries()]
      .filter(([k]) => k.startsWith("audit/"))
      .map(([, v]) => v);
    expect(audits).toHaveLength(2);
    expect(audits[1]).toMatchObject({
      action: "deviceTypeStatusChange",
      actorUid: a.uid,
      targetId: "mytype",
      details: { status: "review" },
    });
  });

  it("refuses verification and labels by the author, and any move by another user", async () => {
    const { author, other, admin } = await setup();
    await author.setDeviceTypeStatus("mytype", 1, "community");
    await expect(author.setDeviceTypeStatus("mytype", 1, "verified")).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(other.setDeviceTypeStatus("mytype", 1, "review")).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(author.setDeviceTypeLabels("mytype", ["deprecated"])).rejects.toMatchObject({
      code: "permission-denied",
    });
    await admin.setDeviceTypeStatus("mytype", 1, "verified");
    await admin.setDeviceTypeLabels("mytype", ["needsReview", "needsReview"]);
    expect(await author.getDeviceType("mytype")).toMatchObject({
      status: "verified",
      labels: ["needsReview"],
    });
    await expect(admin.setDeviceTypeStatus("nope", 1, "verified")).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("keeps feedback threads: readers write in their own name; author or admin resolves", async () => {
    const { author, other, admin, a, o } = await setup();
    await expect(other.addDeviceTypeFeedback(feedback("mytype", o.uid))).rejects.toMatchObject({
      code: "permission-denied",
    }); // still a draft
    await author.setDeviceTypeStatus("mytype", 1, "community");
    const f = feedback("mytype", o.uid);
    await other.addDeviceTypeFeedback(f);
    await expect(other.addDeviceTypeFeedback(feedback("mytype", a.uid))).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      other.addDeviceTypeFeedback(feedback("mytype", o.uid, { resolved: true })),
    ).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(other.resolveDeviceTypeFeedback("mytype", f.id)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await author.resolveDeviceTypeFeedback("mytype", f.id);
    await other.addDeviceTypeFeedback(
      feedback("mytype", o.uid, { kind: "comment", createdAt: T0 + 1 }),
    );
    const list = (await admin.listDeviceTypeFeedback("mytype")).items;
    expect(list.map((x) => [x.kind, x.resolved])).toEqual([
      ["report", true],
      ["comment", false],
    ]);
    await expect(admin.resolveDeviceTypeFeedback("mytype", "missing")).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("nobody moves a version they have not seen", async () => {
    const { author, admin } = await setup();
    await author.setDeviceTypeStatus("mytype", 1, "community");
    await author.setDeviceTypeStatus("mytype", 1, "review");
    await expect(admin.setDeviceTypeStatus("mytype", 2, "verified")).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await admin.listDeviceTypes("review")).items.map((t) => t.id)).toEqual(["mytype"]);
    expect((await admin.listDeviceTypes("community")).items).toEqual([]);
  });
});

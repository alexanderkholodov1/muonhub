/**
 * Operations cut half-way (spec 0113): every multi-step operation of the provider is left in the
 * state an interruption produces, then repeated by its user, who must end where they wanted.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { v2 } from "@muonhub/shared";
import {
  deleteFirestore,
  describeEmu,
  newActor,
  readRtdb,
  seedFirestore,
  seedRtdb,
  type Actor,
} from "./emulator-helpers.js";
import { newStationId, newStreamId } from "./public-station.js";

const stationOf = (ownerUid: string, visibility: v2.Visibility): v2.Station => ({
  schemaVersion: 2,
  id: newStationId(),
  ownerUid,
  name: "Roof",
  location: { lat: -0.2, lon: -78.4, altitudeM: 2400, city: "Quito", countryCode: "EC" },
  publicPrecision: "city",
  visibility,
  timezone: "America/Guayaquil",
  createdAt: Date.now(),
  updatedAt: Date.now(),
});
const deviceOf = (s: v2.Station): v2.Device => ({
  schemaVersion: 2,
  id: newStreamId(),
  ownerUid: s.ownerUid,
  stationId: s.id,
  deviceType: { id: "munra", version: 1 },
  label: "Detector",
  geometry: {
    activeAreaCm2: 25,
    thicknessCm: 1,
    material: "plastic scintillator",
    orientation: "horizontal",
  },
  status: "active",
  createdAt: Date.now(),
});

describeEmu("operations cut half-way", () => {
  let owner: Actor;
  let guest: Actor;
  let station: v2.Station;
  const access = (path = ""): Promise<unknown> => readRtdb(`stationAccess/${station.id}${path}`);

  beforeAll(async () => {
    [owner, guest] = await Promise.all([newActor(), newActor()]);
  });
  beforeEach(async () => {
    station = stationOf(owner.uid, "private");
    await owner.provider.createStation(station);
  });
  afterAll(async () => {
    await Promise.all([owner.provider.close(), guest.provider.close()]);
  });

  it("sharing: a repeat gives the member the access the first attempt did not reach", async () => {
    await owner.provider.addMember(station.id, guest.uid, "viewer");
    await seedRtdb(`stationAccess/${station.id}/viewers`, null);
    await expect(owner.provider.addMember(station.id, guest.uid, "viewer")).rejects.toMatchObject({
      code: "already-exists",
    });
    expect(await access("/viewers")).toEqual({ [guest.uid]: true });
  });

  it("role: a repeat finishes the change in the access mirror", async () => {
    await owner.provider.addMember(station.id, guest.uid, "viewer");
    await owner.provider.changeMemberRole(station.id, guest.uid, "editor");
    await seedRtdb(`stationAccess/${station.id}/editors`, null);
    await seedRtdb(`stationAccess/${station.id}/viewers`, { [guest.uid]: true });
    await owner.provider.changeMemberRole(station.id, guest.uid, "editor");
    expect(await access("/editors")).toEqual({ [guest.uid]: true });
    expect(await access("/viewers")).toBeNull();
  });

  it("visibility: a repeat opens the data of a station already shown as public", async () => {
    await owner.provider.updateStation(station.id, { visibility: "public" });
    await seedRtdb(`stationAccess/${station.id}/public`, false);
    await owner.provider.updateStation(station.id, { visibility: "public" });
    expect(await access("/public")).toBe(true);
  });

  it("offer: a repeat to the same person lets them accept", async () => {
    await owner.provider.offerOwnership(station.id, guest.uid);
    await seedRtdb(`stationAccess/${station.id}/pendingOwner`, null);
    await owner.provider.offerOwnership(station.id, guest.uid);
    await guest.provider.acceptOwnership(station.id);
    expect((await guest.provider.getStation(station.id))?.ownerUid).toBe(guest.uid);
  });

  it("repairStation finishes an acceptance cut after the hand-over", async () => {
    const device = deviceOf(station);
    await owner.provider.createDevice(device);
    await owner.provider.offerOwnership(station.id, guest.uid);
    // What the recipient's batch leaves when nothing after it ran.
    await seedFirestore(`stations/${station.id}`, {
      ...station,
      ownerUid: guest.uid,
      transferId: newStreamId(),
    });
    await deleteFirestore(`ownershipOffers/${station.id}`);
    expect(await guest.provider.repairStation(station.id)).toBe("repaired");
    expect(await access("/ownerUid")).toBe(guest.uid);
    expect((await guest.provider.getDevice(device.id))?.ownerUid).toBe(guest.uid);
    expect(await guest.provider.repairStation(station.id)).toBe("ok");
  });

  it("repairStation restores lost shares and refuses anyone who is not the owner", async () => {
    await owner.provider.addMember(station.id, guest.uid, "editor");
    await seedRtdb(`stationAccess/${station.id}/editors`, null);
    await expect(guest.provider.repairStation(station.id)).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect(await owner.provider.repairStation(station.id)).toBe("repaired");
    expect(await access("/editors")).toEqual({ [guest.uid]: true });
  });

  it("account: deletion resumes when only the sign-in was left", async () => {
    const leaving = await newActor();
    const user = await leaving.provider.getUser(leaving.uid);
    for (const path of [
      `users/${leaving.uid}`,
      `publicProfiles/${leaving.uid}`,
      `usernames/${user?.username ?? ""}`,
    ])
      await deleteFirestore(path);
    await leaving.provider.deleteMyAccount();
    expect(leaving.provider.currentUser()).toBeNull();
    await leaving.provider.close();
  });

  it("account: an admin's deletion resumes after their admin mirror was removed", async () => {
    const [leaving, other] = await Promise.all([newActor(), newActor()]);
    for (const { uid } of [leaving, other]) {
      await seedFirestore(`admins/${uid}`, { uid, addedBy: other.uid, addedAt: Date.now() - 1000 });
      await seedRtdb(`admins/${uid}`, true);
    }
    await seedRtdb(`admins/${leaving.uid}`, null);
    await leaving.provider.deleteMyAccount();
    expect(leaving.provider.currentUser()).toBeNull();
    expect((await other.provider.listAdmins()).items.map((a) => a.uid)).not.toContain(leaving.uid);
    await Promise.all([leaving.provider.close(), other.provider.close()]);
  });

  it("recording: choosing complete twice keeps the moment it started", async () => {
    const device = deviceOf(station);
    await owner.provider.createDevice(device);
    const id = newStreamId();
    await owner.provider.createStream({
      schemaVersion: 2,
      id,
      ownerUid: owner.uid,
      stationId: station.id,
      deviceId: device.id,
      status: "active",
      createdAt: Date.now(),
    });
    await owner.provider.setRecordingMode(id, "complete");
    const since = (await owner.provider.getStream(id))?.recordingSince;
    await new Promise((r) => setTimeout(r, 5));
    await owner.provider.setRecordingMode(id, "complete");
    expect((await owner.provider.getStream(id))?.recordingSince).toBe(since);
  });
});

describeEmu("two people on one station", () => {
  it("an editor cannot rename a public station, and nothing is half renamed", async () => {
    const [owner, editor] = await Promise.all([newActor(), newActor()]);
    const station = stationOf(owner.uid, "public");
    await owner.provider.createStation(station);
    await owner.provider.addMember(station.id, editor.uid, "editor");
    for (const change of [{ name: "Observatory" }, { publicPrecision: "exact" as const }])
      await expect(editor.provider.updateStation(station.id, change)).rejects.toMatchObject({
        code: "permission-denied",
      });
    expect((await owner.provider.getStation(station.id))?.name).toBe(station.name);
    expect((await owner.provider.getPublicStation(station.id))?.name).toBe(station.name);
    await Promise.all([owner.provider.close(), editor.provider.close()]);
  });

  it("two tabs editing different fields both keep their change", async () => {
    const owner = await newActor();
    const station = stationOf(owner.uid, "public");
    await owner.provider.createStation(station);
    await Promise.all([
      owner.provider.updateStation(station.id, { name: "Tab one" }),
      owner.provider.updateStation(station.id, { publicPrecision: "country" }),
    ]);
    expect(await owner.provider.getPublicStation(station.id)).toMatchObject({
      name: "Tab one",
      precision: "country",
    });
    await owner.provider.close();
  });

  it("visitors see at once that a public station's only detector stopped", async () => {
    const owner = await newActor();
    const station = stationOf(owner.uid, "public");
    await owner.provider.createStation(station);
    const device = deviceOf(station);
    await owner.provider.createDevice(device);
    await owner.provider.updateDevice(device.id, { status: "retired" });
    expect((await owner.provider.getPublicStation(station.id))?.active).toBe(false);
    await owner.provider.close();
  });

  it("names a malformed account id as invalid input, not as an internal error", async () => {
    const owner = await newActor();
    const station = stationOf(owner.uid, "private");
    await owner.provider.createStation(station);
    await expect(owner.provider.offerOwnership(station.id, "not a uid")).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await owner.provider.close();
  });
});

/** Reading for the science pages, against the memory provider. */
import { beforeEach, describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import {
  canEditStationMetadata,
  canManageDevicesAndStreams,
  canManageMembers,
  resolveStationRole,
} from "../stations/resolve-role.js";
import { minutesWithoutRow } from "../recordings/pieces.js";
import { readAllPages } from "../seismic/pages.js";
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  histogramBinning,
  listReadableStreams,
  loadRecipeInput,
  readMinutes,
  viewBinMs,
  viewOptions,
} from "./data.js";

const T0 = Date.UTC(2026, 10, 30);
const STREAM = "stream0000000000000001";
const STATION = "station00000000000001";
const hour = (hourStart: number): v2.HourEntry => ({
  hourStart,
  completeMinutes: 60,
  n: 600,
  liveMs: 3_500_000,
  liveSource: "counter",
  pressureHpa: 720,
  pressureMinutes: 60,
});
const minute = (i: number): v2.MinuteRecord => ({
  schemaVersion: 2,
  ts: T0 + i * MINUTE_MS,
  sessionId: "s1",
  n: 10,
  amplitude: { mean: 40, min: 10, max: 300, unit: "mV" },
  liveSource: "nominal",
  quality: { eventIdGaps: 0, clockAnomalies: 0 },
});

let provider: dp.DataProviderV2;
let store: dp.MemoryStore;
let owner: string;
beforeEach(async () => {
  store = new dp.MemoryStore();
  provider = dp.createMemoryProviderV2({ store });
  owner = (await provider.createAccount("owner@example.test", "password123")).uid;
  store.plantDoc(`stations/${STATION}`, {
    schemaVersion: 2,
    id: STATION,
    ownerUid: owner,
    name: "Roof",
    location: { lat: -0.2, lon: -78.5, altitudeM: 2800, city: "Quito", countryCode: "EC" },
    publicPrecision: "hidden",
    visibility: "private",
    timezone: "UTC",
    createdAt: 1,
    updatedAt: 1,
  });
  store.plantDoc("devices/device0000000000000001", {
    schemaVersion: 2,
    id: "device0000000000000001",
    ownerUid: owner,
    stationId: STATION,
    deviceType: { id: "munra", version: 1 },
    label: "Munra",
    geometry: { activeAreaCm2: 25, thicknessCm: 1, material: "EJ-200", orientation: "horizontal" },
    status: "active",
    createdAt: 1,
  });
  await provider.createStream({
    schemaVersion: 2,
    id: STREAM,
    ownerUid: owner,
    stationId: STATION,
    deviceId: "device0000000000000001",
    status: "active",
    createdAt: 1,
  });
});

describe("reading for the science pages", () => {
  it("names each stream by its station and device", async () => {
    expect(await listReadableStreams(provider)).toMatchObject([
      { streamId: STREAM, label: "Roof — Munra", stationId: STATION, stationName: "Roof" },
    ]);
  });

  it("reads every page of a range, in order", async () => {
    await provider.writeMinutes(
      STREAM,
      Array.from({ length: 2500 }, (_, i) => minute(i)),
    );
    const all = await readMinutes(provider, STREAM, T0, T0 + DAY_MS * 2);
    expect(all).toHaveLength(2500);
    expect(all.at(-1)?.ts).toBe(T0 + 2499 * MINUTE_MS);
    const paged = await readAllPages((q) => provider.readMinutes(STREAM, q), T0, T0 + DAY_MS * 2);
    expect(paged).toEqual(all);
  });

  it("gives a recipe its hours inside the range only, with the calibrations of the device", async () => {
    await provider.writeMinutes(STREAM, [minute(0)]);
    for (const day of [T0, T0 + DAY_MS]) {
      const hours = [day, day + 23 * HOUR_MS].map((h) => [
        String(new Date(h).getUTCHours()).padStart(2, "0"),
        hour(h),
      ]);
      const date = new Date(day).toISOString().slice(0, 10);
      store.plantDoc(`streams/${STREAM}/days/${date}`, {
        schemaVersion: 2,
        day: date,
        streamId: STREAM,
        hours: Object.fromEntries(hours) as Record<string, v2.HourEntry>,
        updatedAt: 1,
      });
    }
    const [stream] = await listReadableStreams(provider);
    const input = await loadRecipeInput(provider, stream!, T0 + HOUR_MS, T0 + 2 * DAY_MS, true);
    // The first hour of the first day is outside.
    expect(input.hours?.map((h) => h.hourStart)).toEqual([
      T0 + 23 * HOUR_MS,
      T0 + DAY_MS,
      T0 + DAY_MS + 23 * HOUR_MS,
    ]);
    expect(input.minutes).toEqual([]);
    expect(input.calibrations).toEqual([]);
    const bare = await loadRecipeInput(
      provider,
      { ...stream!, device: null },
      T0,
      T0 + DAY_MS,
      false,
    );
    expect(bare.minutes).toHaveLength(1);
    expect(bare).not.toHaveProperty("hours");
    expect(await histogramBinning(provider, null)).toBeUndefined();
  });

  it("offers the raw view and the latest version of each stored one", () => {
    const view = (id: string, version: number): v2.View => ({
      schemaVersion: 2,
      id,
      version,
      streamId: STREAM,
      name: id,
      recipe: { id: "r", version: 1 },
      steps: [{ kind: "bin", minutes: 60 }],
      authorUid: "u",
      createdAt: 1,
    });
    const options = viewOptions([view("a", 2), view("a", 1), view("b", 1)]);
    expect(options.map((o) => o.name)).toEqual(["Raw", "a (v2)", "b (v1)"]);
    expect(options.map((o) => viewBinMs(o.steps))).toEqual([MINUTE_MS, HOUR_MS, HOUR_MS]);
  });

  it("counts the minutes a conversion would lose", async () => {
    await provider.writeMinutes(STREAM, [minute(0), minute(1)]);
    const piece = { fromTs: T0, toTs: T0 + 5 * MINUTE_MS, minutes: 5 } as v2.RawPiece;
    expect(await minutesWithoutRow(provider, STREAM, [piece])).toBe(3);
  });
});

describe("what a person is in a station", () => {
  it("owner, member, or nobody; an admin acts as the owner of what MuonHub keeps", async () => {
    const station = (await provider.getStation(STATION))!;
    expect(await resolveStationRole(provider, station, owner)).toBe("owner");
    await provider.addMember(STATION, "friend", "editor");
    expect(await resolveStationRole(provider, station, "friend")).toBe("editor");
    expect(await resolveStationRole(provider, station, "nobody")).toBe("non-member");
    const kept = { ...station, ownerUid: v2.CUSTODY_UID };
    expect(await resolveStationRole(provider, kept, owner)).toBe("non-member");
    store.plantDoc(`admins/${owner}`, { uid: owner, addedBy: owner, addedAt: 1 });
    expect(await resolveStationRole(provider, kept, owner)).toBe("owner");
  });

  it("editors manage devices; only the owner names the station and its people", () => {
    const can = (role: "owner" | "editor" | "viewer") => [
      canEditStationMetadata(role),
      canManageMembers(role),
      canManageDevicesAndStreams(role),
    ];
    expect(can("owner")).toEqual([true, true, true]);
    expect(can("editor")).toEqual([false, false, true]);
    expect(can("viewer")).toEqual([false, false, false]);
  });
});

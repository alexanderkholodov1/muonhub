/** Spec 0115 on the page: the plan is stored first, and days to come wait. */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { SeismicComparison } from "./SeismicComparison";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/features/dashboard/TimeChart", () => ({
  TimeChart: ({ label }: { label: string }) => <div data-testid="chart">{label}</div>,
}));
afterEach(cleanup);

async function page() {
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store });
  const me = await provider.createAccount("a@example.org", "password123");
  const stationId = dp.newStationId();
  store.plantDoc(`stations/${stationId}`, {
    schemaVersion: 2,
    id: stationId,
    ownerUid: me.uid,
    name: "Lab",
    location: { lat: 0, lon: 0, altitudeM: 0, city: "Quito", countryCode: "EC" },
    publicPrecision: "city",
    visibility: "private",
    timezone: "UTC",
    createdAt: 1,
    updatedAt: 1,
  });
  const streams: string[] = [];
  for (const type of ["munra", "seismometer-generic"]) {
    const id = dp.newStreamId();
    store.plantDoc(`devices/${type}`, {
      schemaVersion: 2,
      id: type,
      ownerUid: me.uid,
      stationId,
      deviceType: { id: type, version: 1 },
      label: type,
      geometry: { activeAreaCm2: 25, thicknessCm: 1, material: "x", orientation: "horizontal" },
      status: "active",
      createdAt: 1,
    });
    store.plantDoc(`streams/${id}`, {
      schemaVersion: 2,
      id,
      ownerUid: me.uid,
      stationId,
      deviceId: type,
      status: "active",
      createdAt: 1,
    });
    streams.push(id);
  }
  const user = userEvent.setup();
  render(
    <DataProviderRoot provider={provider}>
      <AuthProvider>
        <SeismicComparison />
      </AuthProvider>
    </DataProviderRoot>,
  );
  const pick = (label: string, option: string) =>
    user.selectOptions(screen.getByRole("combobox", { name: label }), option);
  await screen.findByRole("option", { name: "Lab — munra" });
  await pick(t("seismic.compare.particle"), streams[0]!);
  await pick(t("seismic.compare.seismic"), streams[1]!);
  await screen.findByText(t("seismic.plans.count", { count: 0 }));
  const store_ = () => user.click(screen.getByRole("button", { name: t("seismic.compare.load") }));
  return { provider, pick, save: store_, particle: streams[0]! };
}

it("stores the plan, then shows the data and that they already existed", async () => {
  const w = await page();
  await w.save();
  await screen.findByText(t("seismic.protocol.noteAfter"));
  await screen.findByText(t("seismic.plans.count", { count: 1 }));
  const [plan] = (await w.provider.listSeismicPlans(w.particle)).items;
  expect(screen.getByText(plan!.id)).toBeTruthy();
});

it("a plan for days to come is kept, and offers nothing to look at yet", async () => {
  const w = await page();
  const read = vi.spyOn(w.provider, "readMinutes");
  await w.pick(t("seismic.compare.range"), t("seismic.compare.next", { days: 7 }));
  await w.save();
  await screen.findByText(t("seismic.plans.waiting"));
  expect(screen.getByText(new RegExp(t("seismic.plans.before")))).toBeTruthy();
  expect(screen.queryByRole("button", { name: t("seismic.plans.open") })).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("reads nothing when the plan cannot be stored", async () => {
  const w = await page();
  const read = vi.spyOn(w.provider, "readMinutes");
  vi.spyOn(w.provider, "registerSeismicPlan").mockRejectedValue(
    new dp.DataProviderError("unavailable"),
  );
  await w.save();
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryAllByTestId("chart")).toEqual([]);
});

it("shows the older plans when asked, and says while there are more", async () => {
  const w = await page();
  const list = w.provider.listSeismicPlans.bind(w.provider);
  vi.spyOn(w.provider, "listSeismicPlans").mockImplementation(async (id, options) => {
    const all = await list(id);
    // Two pages: nothing of these streams in the first one, the plan in the second.
    return options?.cursor == null
      ? { ...all, items: [], nextCursor: "older" }
      : { ...all, nextCursor: null };
  });
  await w.save();
  await userEvent.click(await screen.findByRole("button", { name: t("seismic.plans.older") }));
  await screen.findByText(t("seismic.plans.count", { count: 1 }));
  expect(screen.queryByRole("button", { name: t("seismic.plans.older") })).toBeNull();
});

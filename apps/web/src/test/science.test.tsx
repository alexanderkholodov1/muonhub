import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import type { ReactNode } from "react";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { ComparePage } from "@/features/science/ComparePage";
import { CoincidencesPage } from "@/features/science/CoincidencesPage";
import { AssemblyEditor } from "@/features/science/AssemblyEditor";
import { DevicePage } from "@/features/science/DevicePage";
import { t } from "@/i18n/t";

const navigation = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app",
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

const MINUTE = 60_000;
const STATION = "station00000000000001";

function mount(provider: dp.DataProviderV2, children: ReactNode) {
  return render(
    <DataProviderRoot provider={provider}>
      <AuthProvider>{children}</AuthProvider>
    </DataProviderRoot>,
  );
}

async function seed(minutes: boolean) {
  const provider = dp.createMemoryProviderV2({ store: new dp.MemoryStore() });
  const user = await provider.createAccount("owner@example.test", "password123");
  const now = Date.now();
  await provider.createStation({
    schemaVersion: 2,
    id: STATION,
    ownerUid: user.uid,
    name: "Roof",
    location: { lat: -0.2, lon: -78.5, altitudeM: 2800, city: "Quito", countryCode: "EC" },
    publicPrecision: "hidden",
    visibility: "private",
    timezone: "America/Guayaquil",
    createdAt: now,
    updatedAt: now,
  } as v2.Station);
  for (const n of [1, 2]) {
    await provider.createDevice({
      schemaVersion: 2,
      id: `device000000000000000${n}`,
      ownerUid: user.uid,
      stationId: STATION,
      deviceType: { id: "cosmicwatch-v2", version: 1 },
      label: `Detector ${n}`,
      geometry: {
        activeAreaCm2: 25,
        thicknessCm: 1,
        material: "EJ-200",
        orientation: "horizontal",
      },
      status: "active",
      createdAt: now,
    });
    await provider.createStream({
      schemaVersion: 2,
      id: `stream0000000000000000${n}`,
      ownerUid: user.uid,
      stationId: STATION,
      deviceId: `device000000000000000${n}`,
      status: "active",
      createdAt: now - 3 * 86_400_000,
    });
    if (minutes) {
      const end = Math.floor(now / MINUTE) * MINUTE;
      const records: v2.MinuteRecord[] = Array.from({ length: 3 * 60 }, (_, i) => ({
        schemaVersion: 2,
        ts: end - (i + 1) * MINUTE,
        sessionId: "s1",
        n: Math.round(n * (600 + 100 * Math.sin(i / 40))),
        amplitude: { mean: 40, min: 10, max: 300, unit: "mV" },
        liveSource: "nominal",
        quality: { eventIdGaps: 0, clockAnomalies: 0 },
      }));
      await provider.writeMinutes(`stream0000000000000000${n}`, records);
    }
  }
  return provider;
}

beforeEach(() => {
  navigation.query = "";
});
afterEach(() => cleanup());

describe("science pages (spec 0095 CA5)", () => {
  it("the assembly survives a position being typed, when two plates coincide", async () => {
    const provider = await seed(false);
    mount(provider, <AssemblyEditor stationId={STATION} canEdit />);
    const user = userEvent.setup();
    const include = await screen.findAllByRole("checkbox", { name: t("science.assembly.include") });
    for (const box of include) if (!(box as HTMLInputElement).checked) await user.click(box);
    for (const n of [1, 2]) await user.clear(screen.getByLabelText(`Detector ${n} z`));
    expect(await screen.findByText(t("science.assembly.impossible"))).toBeTruthy();
    await user.type(screen.getByLabelText("Detector 2 z"), "20");
    await waitFor(() => expect(screen.queryByText(t("science.assembly.impossible"))).toBeNull());
  });

  it("compares two streams and shows the statistics and parameter card", async () => {
    const provider = await seed(true);
    mount(provider, <ComparePage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: /Detector 1/ }));
    await user.click(await screen.findByRole("checkbox", { name: /Detector 2/ }));
    await user.click(screen.getByRole("button", { name: t("science.compare.run") }));
    expect(await screen.findByText(t("science.stats.title"))).toBeTruthy();
    expect(screen.getByText(t("science.card.title"))).toBeTruthy();
  });

  it("analyzes the synthetic stacked pair and finds a plateau", async () => {
    const provider = await seed(false);
    mount(provider, <CoincidencesPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: t("science.coinc.source.demo") }));
    await user.click(screen.getByRole("button", { name: t("science.coinc.demo") }));
    await user.click(screen.getByRole("button", { name: t("science.coinc.analyze") }));
    expect(await screen.findByText(t("science.coinc.result"))).toBeTruthy();
    expect(screen.queryByText(t("science.coinc.noPlateau"))).toBeNull();
  });

  it("saves a new calibration version of a device", async () => {
    const provider = await seed(false);
    navigation.query = "id=device0000000000000001";
    mount(provider, <DevicePage />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(t("science.cal.newParam")), "mpv");
    await user.click(screen.getByRole("button", { name: t("science.cal.add") }));
    await user.click(screen.getByRole("button", { name: t("science.cal.save") }));
    await waitFor(async () =>
      expect((await provider.listCalibrations("device0000000000000001")).items).toHaveLength(1),
    );
    expect(await screen.findByText(t("science.cal.saved"))).toBeTruthy();
  });
});

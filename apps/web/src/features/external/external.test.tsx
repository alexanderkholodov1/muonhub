import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { parseNmdbAscii } from "@muonhub/external-data";
import type { v2 } from "@muonhub/shared";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { t } from "@/i18n/t";
import { ExternalPage } from "./ExternalPage";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app/external",
  useSearchParams: () => new URLSearchParams(""),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Tests run from apps/web; the recorded answers live with the package that parses them.
const fixture = (name: string): string =>
  readFileSync(join(process.cwd(), "../../packages/external-data/fixtures", name), "utf8");
const MINUTE = 60_000;

async function seedStreamFollowingOulu() {
  const provider = dp.createMemoryProviderV2({ store: new dp.MemoryStore() });
  const user = await provider.createAccount("owner@example.test", "password123");
  const now = Date.now();
  const station = "station00000000000001";
  await provider.createStation({
    schemaVersion: 2,
    id: station,
    ownerUid: user.uid,
    name: "Roof",
    location: { lat: -0.2, lon: -78.5, altitudeM: 2800, city: "Quito", countryCode: "EC" },
    publicPrecision: "hidden",
    visibility: "private",
    timezone: "UTC",
    createdAt: now,
    updatedAt: now,
  } as v2.Station);
  await provider.createDevice({
    schemaVersion: 2,
    id: "device0000000000000001",
    ownerUid: user.uid,
    stationId: station,
    deviceType: { id: "cosmicwatch-v2", version: 1 },
    label: "Detector",
    geometry: { activeAreaCm2: 25, thicknessCm: 1, material: "EJ-200", orientation: "horizontal" },
    status: "active",
    createdAt: now,
  });
  await provider.createStream({
    schemaVersion: 2,
    id: "stream0000000000000001",
    ownerUid: user.uid,
    stationId: station,
    deviceId: "device0000000000000001",
    status: "active",
    createdAt: Date.UTC(2024, 4, 1),
  });
  // A muon rate that follows Oulu's relative change, at a quarter of its amplitude.
  const oulu = parseNmdbAscii(fixture("nmdb-mxco-oulu-2024-05.txt"))[1]!.points;
  const records: v2.MinuteRecord[] = oulu.flatMap((p) =>
    Array.from({ length: 60 }, (_, m) => ({
      schemaVersion: 2 as const,
      ts: p.t + m * MINUTE,
      sessionId: "s1",
      n: Math.round(6000 * (1 + (p.v / 98.7 - 1) / 4)),
      amplitude: { mean: 40, min: 10, max: 300, unit: "mV" as const },
      liveSource: "nominal" as const,
      quality: { eventIdGaps: 0, clockAnomalies: 0 },
    })),
  );
  await provider.writeMinutes("stream0000000000000001", records);
  return provider;
}

describe("external-data page (spec 0100)", () => {
  it("puts a stream beside a downloaded NMDB file, finds the decrease and correlates", async () => {
    const provider = await seedStreamFollowingOulu();
    render(
      <DataProviderRoot provider={provider}>
        <AuthProvider>
          <ExternalPage />
        </AuthProvider>
      </DataProviderRoot>,
    );
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Roof — Detector" })).toBeTruthy(),
    );
    fireEvent.change(screen.getByLabelText(t("external.stream")), {
      target: { value: "stream0000000000000001" },
    });
    fireEvent.change(screen.getByLabelText(t("external.from")), {
      target: { value: "2024-05-08" },
    });
    fireEvent.change(screen.getByLabelText(t("external.to")), { target: { value: "2024-05-14" } });
    fireEvent.click(screen.getByRole("button", { name: t("external.loadStream") }));
    const file = new File([fixture("nmdb-mxco-oulu-2024-05.txt")], "nmdb.txt", {
      type: "text/plain",
    });
    fireEvent.change(screen.getByLabelText(t("external.file"), { exact: false }), {
      target: { files: [file] },
    });
    const compare = (await screen.findByLabelText(t("external.compareWith"))) as HTMLSelectElement;
    fireEvent.change(compare, { target: { value: "1" } }); // OULU
    await waitFor(() => expect(screen.getByText(t("external.r"))).toBeTruthy());
    const r = Number(screen.getByText(t("external.r")).nextElementSibling?.textContent);
    expect(r).toBeGreaterThan(0.99);
    // Both series move slowly: few independent hours, so no p-value is claimed.
    expect(screen.getByText(t("external.pNotComputable"))).toBeTruthy();
    expect(screen.getByText(/decreases of the detector's rate found/)).toBeTruthy();
    expect(screen.getByText(/We acknowledge the NMDB database/)).toBeTruthy();
  });

  it("fetches the Kp index in the browser and explains a refused answer", async () => {
    const provider = dp.createMemoryProviderV2({ store: new dp.MemoryStore() });
    await provider.createAccount("owner@example.test", "password123");
    const body = { current: fixture("swpc-kp-2026-12.json") };
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, text: async () => body.current }));
    render(
      <DataProviderRoot provider={provider}>
        <AuthProvider>
          <ExternalPage />
        </AuthProvider>
      </DataProviderRoot>,
    );
    fireEvent.click(screen.getByRole("button", { name: t("external.fetchKp") }));
    await waitFor(() => expect(screen.getByLabelText(t("external.compareWith"))).toBeTruthy());
    expect(screen.getByText(/Planetary K index: NOAA/)).toBeTruthy();
    body.current = "<html>maintenance</html>";
    fireEvent.click(screen.getByRole("button", { name: t("external.fetchKp") }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(t("external.error.unexpected-shape")),
    );
  });
});

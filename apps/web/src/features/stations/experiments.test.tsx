/** Spec 0110 on the web: the form, and the destination of an imported recording. */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { PlaceSection } from "@/features/recordings/PlaceSection";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { readExperiment } from "./ExperimentFields";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
afterEach(cleanup);

const form = (fields: Record<string, string>): FormData => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};

describe("experiments", () => {
  it("reads the route, and says which line is wrong", () => {
    expect(
      readExperiment(form({ description: " Flight ", route: "0, -78, 2400\n\n4,-74,11000" })),
    ).toEqual({
      description: "Flight",
      route: [
        { lat: 0, lon: -78, altitudeM: 2400 },
        { lat: 4, lon: -74, altitudeM: 11_000 },
      ],
    });
    expect(readExperiment(form({ description: "x", route: "0, -78, 2400\n4, ,1" }))).toBe(
      t("experiment.routeInvalid", { line: 2 }),
    );
    expect(readExperiment(form({ description: "x", route: "0, -78, 2400" }))).toBe(
      t("experiment.routeCount"),
    );
  });

  it("the owner moves an imported recording to an experiment", async () => {
    const store = new dp.MemoryStore();
    const provider = dp.createMemoryProviderV2({ store });
    const me = await provider.createAccount("a@example.org", "password123");
    const place = (name: string, experiment?: v2.Experiment): v2.Station => ({
      schemaVersion: 2,
      id: dp.newStationId(),
      ownerUid: me.uid,
      name,
      location: { lat: 0, lon: 0, altitudeM: 0, city: "Quito", countryCode: "EC" },
      publicPrecision: "city",
      visibility: "private",
      timezone: "America/Guayaquil",
      ...(experiment === undefined ? {} : { experiment }),
      createdAt: 1,
      updatedAt: 1,
    });
    const lab = place("Lab");
    const flight = place("Flight", { description: "On a plane" });
    for (const s of [lab, flight]) store.plantDoc(`stations/${s.id}`, s);
    store.plantDoc("devices/dev1", {
      schemaVersion: 2,
      id: "dev1",
      ownerUid: me.uid,
      stationId: lab.id,
      deviceType: { id: "cosmicwatch-v3x", version: 1 },
      label: "Munra",
      geometry: {
        activeAreaCm2: 25,
        thicknessCm: 1,
        material: "plastic scintillator",
        orientation: "horizontal",
      },
      status: "active",
      createdAt: 1,
    });
    const stream: v2.Stream = {
      schemaVersion: 2,
      id: dp.newStreamId(),
      ownerUid: me.uid,
      stationId: lab.id,
      deviceId: "dev1",
      status: "stopped",
      createdAt: 1,
      origin: "import",
    };
    store.plantDoc(`streams/${stream.id}`, stream);
    const user = userEvent.setup();
    render(
      <DataProviderRoot provider={provider}>
        <AuthProvider>
          <PlaceSection stream={stream} station={lab} minutes={[]} onMoved={() => undefined} />
        </AuthProvider>
      </DataProviderRoot>,
    );
    await screen.findByRole("option", { name: "Flight (experiment)" });
    await user.selectOptions(screen.getByRole("combobox"), flight.id);
    await user.click(screen.getByRole("button", { name: t("place.move") }));
    await screen.findByText(t("place.moved", { name: "Flight" }));
    await waitFor(async () =>
      expect((await provider.getStream(stream.id))?.stationId).toBe(flight.id),
    );
  });
});

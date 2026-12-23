import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import { plannedMuograph } from "@muonhub/muography";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { analyse, simulateExposure } from "./compute";
import { MuographyPage } from "./MuographyPage";

afterEach(cleanup);

describe("muography computations", () => {
  it("recovers open sky and a planted opacity from the virtual muograph", () => {
    const g = plannedMuograph();
    const sky = simulateExposure({ seed: 11, hours: 0.5, targetOpacity: null });
    const target = simulateExposure({ seed: 12, hours: 0.5, targetOpacity: 600 });
    const a = analyse(g, sky.exposure, target.exposure);
    // Self-consistency (simulator and model share the flux): normalization ≈ 1 within 5σ.
    expect(Math.abs(a.openSky.normalization - 1)).toBeLessThan(5 * a.openSky.normalizationError);
    // Opacity of well-populated bins around the planted 600 g/cm² (statistical spread of 30 min).
    const good = a.bins
      .filter((b) => (sky.exposure.counts[b.index] ?? 0) >= 80 && b.opacity?.value != null)
      .map((b) => b.opacity!.value!)
      .sort((x, y) => x - y);
    expect(good.length).toBeGreaterThan(5);
    const median = good[Math.floor(good.length / 2)]!;
    expect(median).toBeGreaterThan(450);
    expect(median).toBeLessThan(750);
    // Transmission intervals bracket their point estimates.
    for (const b of a.bins) {
      const tr = b.transmission;
      if (tr?.value == null) continue;
      expect(tr.interval.lower).toBeLessThanOrEqual(tr.value);
      expect(tr.interval.upper).toBeGreaterThanOrEqual(tr.value);
    }
    expect(sky.tracks.length).toBeGreaterThan(0);
    expect(sky.exposure.stripHits?.[0]).toHaveLength(g.nx);
  }, 15_000);
});

describe("MuographyPage", () => {
  const provider = {
    listMyStations: () => Promise.resolve({ items: [], nextCursor: null }),
    listSharedWithMe: () => Promise.resolve({ items: [], nextCursor: null }),
  } as unknown as dp.DataProviderV2;

  it("shows the notice and computes feasibility for the planned geometry", async () => {
    render(
      <DataProviderRoot provider={provider}>
        <MuographyPage />
      </DataProviderRoot>,
    );
    expect(screen.getByRole("heading", { level: 1, name: t("muography.title") })).toBeTruthy();
    expect(screen.getByText(t("muography.notice"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("muography.feasibility.compute") }));
    expect(await screen.findByText(t("muography.feasibility.median"))).toBeTruthy();
    expect(screen.getByRole("img", { name: t("muography.feasibility.exposure") })).toBeTruthy();
  });

  it("says so when no station has a muograph", async () => {
    render(
      <DataProviderRoot provider={provider}>
        <MuographyPage />
      </DataProviderRoot>,
    );
    fireEvent.click(screen.getByLabelText(t("muography.source.stream")));
    expect(await screen.findByText(t("muography.stream.none"))).toBeTruthy();
  });
});

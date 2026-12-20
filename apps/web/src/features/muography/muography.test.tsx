import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { plannedMuograph } from "@muonhub/muography";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { analyse, geometryOfHour, simulateExposure, sumHours } from "./compute";
import { MuographyPage } from "./MuographyPage";

afterEach(cleanup);

const hour = (over: {
  hourStart: number;
  counts: number[];
  liveMs: number;
  hash?: string;
  planeHits?: number[];
}): v2.MuographyHour =>
  ({
    schemaVersion: 2,
    streamId: "abcdefghijklmnopqrst",
    sessionId: "s1",
    hourStart: over.hourStart,
    completeMinutes: 60,
    liveSource: "nominal",
    liveMs: over.liveMs,
    binning: { kind: "stripOffset", nx: 2, ny: 2 },
    counts: over.counts,
    quality: {
      ambiguous: 0,
      wideCluster: 0,
      incomplete: 0,
      stationSingles: [0, 0],
      planeHits: over.planeHits ?? [1, 2, 3, 4],
      offsetTracks: 0,
      offsetCount: 0,
      malformedLines: 0,
      clockAnomalies: 0,
    },
    provenance: {
      reconstructionVersion: 1,
      geometryHash: over.hash ?? "0000abcd",
      geometryLabel: "test",
      stations: 3,
      pitchCm: 5,
      leverArmCm: 50,
      pointing: { zenithDeg: 0, azimuthDeg: 0 },
      windowUs: 1,
      maxClusterSize: 2,
      ambiguity: "reject",
      agentVersion: "test",
      deviceTypeId: "muograph-assumed",
      deviceTypeVersion: 1,
    },
    createdAt: over.hourStart,
  }) as v2.MuographyHour;

describe("muography computations", () => {
  it("sums hours of one geometry and leaves the others out, counted", () => {
    const c = (k: number) => Array.from({ length: 9 }, () => k);
    const r = sumHours([
      hour({ hourStart: 0, counts: c(1), liveMs: 3_600_000 }),
      hour({ hourStart: 3_600_000, counts: c(2), liveMs: 1_800_000 }),
      hour({ hourStart: 7_200_000, counts: c(5), liveMs: 3_600_000, hash: "ffff0000" }),
    ]);
    expect(r.exposure?.counts).toEqual(c(3));
    expect(r.exposure?.liveS).toBe(5400);
    expect(r.exposure?.planeHits).toEqual([2, 4, 6, 8]);
    expect(r.exposure?.hours).toBe(2);
    expect(r.skippedOtherGeometry).toBe(1);
    expect(sumHours([]).exposure).toBeNull();
  });

  it("reads the geometry of an hour with evenly spaced stations", () => {
    const g = geometryOfHour(hour({ hourStart: 0, counts: new Array(9).fill(0), liveMs: 1 }));
    expect(g.stationZCm).toEqual([0, 25, 50]);
    expect(g.channelMap).toHaveLength(3 * (2 + 2));
  });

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

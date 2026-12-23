import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { HONESTY_NOTICE } from "@muonhub/seismic";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { en } from "@/i18n/en";
import { t } from "@/i18n/t";
import { SampledDashboard } from "./SampledDashboard";

vi.mock("@/features/dashboard/TimeChart", () => ({
  TimeChart: ({ label }: { label: string }) => <div data-testid="chart">{label}</div>,
}));

const MINUTE = 60_000;

const channel = (
  c: number,
  over: Partial<v2.SampledMinuteRecord["channels"][number]> = {},
): v2.SampledMinuteRecord["channels"][number] => ({
  channel: c,
  samples: 6000,
  mean: 0,
  rms: 10,
  peak: 40,
  min: -40,
  max: 40,
  bandRms: 3,
  triggers: 0,
  warmup: false,
  ...over,
});

const minute = (
  ts: number,
  channels: v2.SampledMinuteRecord["channels"] = [channel(0)],
): v2.SampledMinuteRecord => ({
  schemaVersion: 2,
  ts,
  sessionId: "s1",
  recipe: { id: "seismic-minute-features", version: 1 },
  rateHz: 100,
  unit: "count",
  channels,
});

afterEach(cleanup);

describe("honesty", () => {
  it("shows the package's notice word for word", () => {
    expect(en["seismic.notice"]).toBe(HONESTY_NOTICE);
  });

  it("never claims prediction in any seismic UI string", () => {
    for (const [key, text] of Object.entries(en)) {
      if (!key.startsWith("seismic.")) continue;
      for (const m of text.matchAll(/predict|forecast/gi)) {
        // Only negations are allowed ("neither … nor a forecast", "not … prediction").
        const before = text.slice(0, m.index).toLowerCase();
        expect(/\b(not|neither|nor|never|no)\b/.test(before), `${key}: ${text}`).toBe(true);
      }
    }
  });
});

describe("SampledDashboard", () => {
  function provider(
    minutes: v2.SampledMinuteRecord[],
    events: v2.SeismicEvent[],
  ): dp.DataProviderV2 {
    const page = <T,>(items: T[]) => Promise.resolve({ items, nextCursor: null });
    return {
      readSampledMinutes: () => page(minutes),
      readSeismicEvents: () => page(events),
    } as unknown as dp.DataProviderV2;
  }

  it("draws one chart per channel and lists the event catalogue", async () => {
    const now = Math.floor(Date.now() / MINUTE) * MINUTE;
    const ms = [minute(now - 10 * MINUTE, [channel(0), channel(1)])];
    const ev = {
      schemaVersion: 2,
      sessionId: "s1",
      recipe: { id: "seismic-minute-features", version: 1 },
      channel: 0,
      onsetTs: now - 10 * MINUTE + 5000,
      endTs: now - 10 * MINUTE + 9000,
      durationMs: 4000,
      peak: 120.5,
      maxRatio: 6.2,
      truncated: false,
    } as unknown as v2.SeismicEvent;
    render(
      <DataProviderRoot provider={provider(ms, [ev])}>
        <SampledDashboard streamId="st1" title="Seismometer" station={{ id: "a", name: "Lab" }} />
      </DataProviderRoot>,
    );
    expect(await screen.findAllByTestId("chart")).toHaveLength(2);
    expect(
      screen.getByRole("heading", { name: t("seismic.channel", { channel: 1 }) }),
    ).toBeTruthy();
    expect(await screen.findByText("120.5")).toBeTruthy();
    expect(screen.getByText(t("seismic.dashboard.compare")).getAttribute("href")).toBe(
      "/app/seismic?seismic=st1",
    );
  });

  it("says so when the range is empty", async () => {
    render(
      <DataProviderRoot provider={provider([], [])}>
        <SampledDashboard streamId="st1" title="Seismometer" station={null} />
      </DataProviderRoot>,
    );
    expect(await screen.findByText(t("seismic.noData"))).toBeTruthy();
    expect(await screen.findByText(t("seismic.catalogue.empty"))).toBeTruthy();
  });
});

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { HONESTY_NOTICE } from "@muonhub/seismic";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { en } from "@/i18n/en";
import { t } from "@/i18n/t";
import { channelsOf, featureSeries, isSampledDeviceType, sampledCoverage } from "./series";
import { SampledDashboard } from "./SampledDashboard";
import { countFlags } from "./SeismicComparison";

vi.mock("@/features/dashboard/TimeChart", () => ({
  TimeChart: ({ label }: { label: string }) => <div data-testid="chart">{label}</div>,
}));

const MINUTE = 60_000;
const T0 = 1_766_000_000_000 - (1_766_000_000_000 % MINUTE);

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

describe("sampled-stream helpers", () => {
  it("leaves a gap (null), never 0, where a minute is missing or a value is absent", () => {
    const warm = channel(0, { warmup: true });
    delete (warm as { bandRms?: number }).bandRms;
    delete (warm as { triggers?: number }).triggers;
    const s = featureSeries(
      [minute(T0, [warm]), minute(T0 + 2 * MINUTE)],
      0,
      "bandRms",
      T0,
      T0 + 3 * MINUTE,
    );
    expect(s.y).toEqual([null, null, 3]);
    expect(s.x).toEqual([T0 / 1000, (T0 + MINUTE) / 1000, (T0 + 2 * MINUTE) / 1000]);
  });

  it("measures coverage over the minutes of the range only", () => {
    const ms = [minute(T0), minute(T0 + MINUTE), minute(T0 + 9 * MINUTE)];
    expect(sampledCoverage(ms, T0, T0 + 4 * MINUTE)).toBe(50);
    expect(sampledCoverage(ms, T0, T0)).toBe(0);
  });

  it("lists channels in order and recognises the seismic device type", () => {
    expect(
      channelsOf([minute(T0, [channel(2), channel(0)]), minute(T0 + MINUTE, [channel(1)])]),
    ).toEqual([0, 1, 2]);
    expect(isSampledDeviceType("seismometer-generic")).toBe(true);
    expect(isSampledDeviceType("munra")).toBe(false);
    expect(isSampledDeviceType(undefined)).toBe(false);
  });

  it("counts minutes flagged by the seismic channel by reason", () => {
    const quiet = Array.from({ length: 20 }, (_, i) => minute(T0 + i * MINUTE));
    const loud = minute(T0 + 20 * MINUTE, [channel(0, { bandRms: 500, triggers: 1 })]);
    const particle = [...quiet, loud].map((m) => ({ ts: m.ts }) as v2.MinuteRecord);
    particle.push({ ts: T0 + 30 * MINUTE } as v2.MinuteRecord);
    const counts = countFlags(particle, [...quiet, loud]);
    expect(counts.vibration).toBe(1);
    expect(counts.event).toBe(1);
    expect(counts["no-seismic-data"]).toBe(1);
  });
});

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

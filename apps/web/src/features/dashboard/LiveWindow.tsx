"use client";

/**
 * Every event of the last minutes, as it arrives (spec 0094 FR1). It holds one of the Realtime
 * Database's 100 connections, so it opens on request and closes while the page is hidden.
 */
import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { liveWindow } from "@muonhub/app-core/dashboard/live";
import { TimeChart } from "./TimeChart";

const WINDOWS = [
  { minutes: 1, binMs: 2_000 },
  { minutes: 5, binMs: 10_000 },
] as const;
const KEEP_MS = 6 * 60_000;

export function LiveWindow({ streamId }: { streamId: string }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="live-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <h2 id="live-title" className="text-lg font-medium">
          {t("live.title")}
        </h2>
        <button
          className="rounded-md border border-border px-3 py-1.5"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t(open ? "live.close" : "live.open")}
        </button>
      </div>
      {open && <LiveEvents streamId={streamId} />}
    </section>
  );
}

function LiveEvents({ streamId }: { streamId: string }): ReactNode {
  const provider = useDataProvider();
  const [events, setEvents] = useState<v2.LiveEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const change = (): void => setVisible(document.visibilityState === "visible");
    change();
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);

  useEffect(() => {
    if (provider === null || !visible) return;
    setError(null);
    // The subscription delivers the current window again, so what was held is replaced.
    setEvents([]);
    let batch: v2.LiveEvent[] = [];
    const stop = provider.subscribeLive(streamId, {
      onData: (event) => void batch.push(event),
      onError: (cause) => setError(errorMessage(cause)),
      onInvalid: (entry) => console.warn("live event set aside", entry),
    });
    // Drawn once per second, however many events arrive.
    const timer = setInterval(() => {
      const at = Date.now();
      const fresh = batch;
      batch = [];
      setNow(at);
      setEvents((held) => [...held, ...fresh].filter((e) => e.t >= at - KEEP_MS));
    }, 1000);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [provider, streamId, visible]);

  return (
    <>
      {error !== null && <p role="alert">{error}</p>}
      <LiveCharts events={events} now={now} />
    </>
  );
}

/** The count per bin and the size of each of the last events, from any source. */
export function LiveCharts({
  events,
  now,
}: {
  events: readonly v2.LiveEvent[];
  now: number;
}): ReactNode {
  const [index, setIndex] = useState<0 | 1>(0);
  const { minutes, binMs } = WINDOWS[index];
  const view = useMemo(
    () => liveWindow(events, now, minutes * 60_000, binMs),
    [events, now, minutes, binMs],
  );
  const last = view.events[view.events.length - 1];
  return (
    <div className="space-y-4">
      <div role="group" aria-label={t("dashboard.range")} className="flex flex-wrap gap-2">
        {WINDOWS.map((w, i) => (
          <button
            key={w.minutes}
            aria-pressed={index === i}
            onClick={() => setIndex(i === 0 ? 0 : 1)}
            className={`rounded-md border px-3 py-1.5 ${
              index === i ? "border-accent text-accent" : "border-border"
            }`}
          >
            {t("live.minutes", { count: w.minutes })}
          </button>
        ))}
      </div>
      <p>
        {last === undefined
          ? t("live.waiting")
          : t("live.count", { count: view.events.length, minutes })}
      </p>
      <TimeChart
        x={view.x}
        y={view.counts}
        label={t("live.chart.rate")}
        unit={t("live.chart.rate.unit", { seconds: binMs / 1000 })}
        kind="bars"
        height={180}
      />
      <TimeChart
        x={view.events.map((e) => e.t / 1000)}
        y={view.events.map((e) => e.amplitude)}
        label={t("live.chart.amplitude")}
        unit={t("live.chart.amplitude.unit")}
        kind="points"
        height={220}
      />
    </div>
  );
}

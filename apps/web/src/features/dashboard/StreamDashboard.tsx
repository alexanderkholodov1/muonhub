"use client";

/**
 * Stream dashboard (spec 0090): the per-minute charged-particle rate as recorded, barometric pressure
 * and temperature, the mean rate with its Poisson uncertainty, data freshness shown apart from the
 * connection, and the recording sessions with their source.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import { Stat } from "@muonhub/ui";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t, type MessageKey } from "@/i18n/t";
import { formatTime } from "./format";
import {
  MINUTE_MS,
  amplitudeUnit,
  coveragePercent,
  freshness,
  minutesToCsv,
  rangeStats,
  toChartData,
} from "./series";
import { TimeChart } from "./TimeChart";
import { useStreamMinutes } from "./useStreamMinutes";
import { StreamScienceSection } from "@/features/science/StreamScience";
import { SampledDashboard } from "@/features/seismic/SampledDashboard";
import { isSampledDeviceType } from "@/features/seismic/series";

const RANGES: ReadonlyArray<{ hours: number; label: MessageKey }> = [
  { hours: 1, label: "dashboard.range.1h" },
  { hours: 6, label: "dashboard.range.6h" },
  { hours: 24, label: "dashboard.range.24h" },
  { hours: 72, label: "dashboard.range.72h" },
  { hours: 168, label: "dashboard.range.7d" },
  { hours: 720, label: "dashboard.range.30d" },
];

/** Local calendar day `YYYY-MM-DD` of a time. */
const dayInput = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Start of a local calendar day given as `YYYY-MM-DD`, or null when it is not a valid date. */
const dayStart = (value: string): number | null => {
  const [y, m, d] = value.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  const ms = new Date(y, m - 1, d).getTime();
  return Number.isNaN(ms) ? null : ms;
};

function downloadCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const time = (ms: number): string => formatTime(ms);

export function StreamDashboard({ streamId }: { streamId: string }): ReactNode {
  const provider = useDataProvider();
  const [hours, setHours] = useState(24);
  const [custom, setCustom] = useState(false);
  const [fromDay, setFromDay] = useState(() => dayInput(Date.now() - 7 * 86_400_000));
  const [toDay, setToDay] = useState(() => dayInput(Date.now()));
  const customFrom = dayStart(fromDay);
  const customToStart = dayStart(toDay);
  // The "to" day is included: the range ends at the start of the next day, never in the future.
  const customTo =
    customToStart === null
      ? null
      : Math.min(customToStart + 86_400_000, Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
  const fixed =
    custom && customFrom !== null && customTo !== null && customFrom < customTo
      ? { fromTs: customFrom, toTs: customTo }
      : null;
  const meta = useResource(provider === null ? null : `stream:${streamId}`, async () => {
    if (provider === null) throw new Error("no provider");
    const stream = await provider.getStream(streamId);
    if (stream === null) return null;
    const [station, device, sessions] = await Promise.all([
      provider.getStation(stream.stationId),
      provider.getDevice(stream.deviceId),
      provider.listSessions(streamId, { limit: 20 }),
    ]);
    return { stream, station, device, sessions: sessions.items };
  });
  const data = useStreamMinutes(provider, streamId, hours, MINUTE_MS, fixed);

  // Until the stream's name is known, a generic heading keeps the page navigable by heading.
  const pending = <h1 className="sr-only">{t("dashboard.title")}</h1>;
  if (meta.status === "loading") {
    return (
      <>
        {pending}
        <p role="status">{t("state.loading")}</p>
      </>
    );
  }
  if (meta.status === "error") {
    return (
      <div role="alert">
        {pending}
        <p>{meta.error}</p>
        <button className="mt-2 underline" onClick={meta.reload}>
          {t("state.retry")}
        </button>
      </div>
    );
  }
  if (meta.data === null) {
    return (
      <>
        {pending}
        <p role="alert">{t("error.notFound")}</p>
      </>
    );
  }

  const { station, device, sessions } = meta.data;
  // A sampled stream (the seismic sensor) has features and an event catalogue, not event minutes.
  if (isSampledDeviceType(device?.deviceType.id)) {
    return (
      <SampledDashboard
        streamId={streamId}
        title={device?.label ?? t("dashboard.title")}
        station={station === null ? null : { id: station.id, name: station.name }}
      />
    );
  }
  const stats = rangeStats(data.minutes, data.fromTs, data.toTs);
  const chart = toChartData(data.minutes);
  const fresh = freshness(stats.lastTs, Date.now());
  const span = Math.round((data.toTs - data.fromTs) / MINUTE_MS);
  const mirrored = sessions.some((s) => s.agentVersion.startsWith("v5-mirror"));
  const freshTone =
    fresh === "fresh" ? "text-[var(--color-success)]" : "text-[var(--color-warning)]";

  return (
    <div className="space-y-8">
      <div>
        {station !== null && (
          <Link className="text-secondary underline" href={`/app/station?id=${station.id}`}>
            {station.name}
          </Link>
        )}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {device?.label ?? t("dashboard.title")}
        </h1>
        {mirrored && (
          <p className="mt-3 rounded-md border border-border bg-surface px-4 py-3">
            {t("dashboard.source.v5Mirror")}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <div role="group" aria-label={t("dashboard.range")} className="flex gap-2">
          {RANGES.map((r) => (
            <button
              key={r.hours}
              aria-pressed={!custom && hours === r.hours}
              onClick={() => {
                setCustom(false);
                setHours(r.hours);
              }}
              className={`rounded-md border px-3 py-1.5 ${
                !custom && hours === r.hours ? "border-accent text-accent" : "border-border"
              }`}
            >
              {t(r.label)}
            </button>
          ))}
          <button
            aria-pressed={custom}
            onClick={() => setCustom(true)}
            className={`rounded-md border px-3 py-1.5 ${
              custom ? "border-accent text-accent" : "border-border"
            }`}
          >
            {t("dashboard.range.custom")}
          </button>
        </div>
        {custom && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              {t("dashboard.range.from")}
              <input
                type="date"
                value={fromDay}
                max={toDay}
                onChange={(e) => setFromDay(e.target.value)}
                className="rounded-md border border-border bg-surface px-2 py-1"
              />
            </label>
            <label className="flex items-center gap-2">
              {t("dashboard.range.to")}
              <input
                type="date"
                value={toDay}
                min={fromDay}
                onChange={(e) => setToDay(e.target.value)}
                className="rounded-md border border-border bg-surface px-2 py-1"
              />
            </label>
            {fixed === null && <span role="alert">{t("dashboard.range.invalid")}</span>}
          </div>
        )}
        <button
          className="rounded-md border border-border px-3 py-1.5"
          disabled={data.minutes.length === 0}
          onClick={() =>
            downloadCsv(
              `muonhub-${streamId}-${dayInput(data.fromTs)}-${dayInput(data.toTs)}.csv`,
              minutesToCsv(data.minutes),
            )
          }
        >
          {t("dashboard.csv")}
        </button>
        <p aria-live="polite">
          <span className="text-secondary">{t("dashboard.freshness.label")}</span>{" "}
          <span className={freshTone}>{t(`dashboard.freshness.${fresh}`)}</span>
          {stats.lastTs !== null && (
            <span className="text-secondary">
              {t("ui.separator")}
              {t("dashboard.lastMinute", { time: time(stats.lastTs) })}
            </span>
          )}
        </p>
        <p aria-live="polite">
          <span className="text-secondary">{t("dashboard.connection.label")}</span>{" "}
          {data.error === null ? (
            <span>{t("dashboard.connection.ok")}</span>
          ) : (
            <span className="text-[var(--color-danger)]">{t("dashboard.connection.failed")}</span>
          )}
          {data.lastOkAt !== null && (
            <span className="text-secondary">
              {t("ui.separator")}
              {t("dashboard.lastRefresh", { time: time(data.lastOkAt) })}
            </span>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label={t("dashboard.stat.rate")}
          loading={data.status === "loading"}
          {...(stats.meanPerMin === null || stats.sigmaPerMin === null
            ? {}
            : { value: `${stats.meanPerMin.toFixed(1)} ± ${stats.sigmaPerMin.toFixed(1)}` })}
          unit={t("dashboard.stat.rate.unit")}
          note={t("dashboard.stat.rate.note")}
        />
        <Stat
          label={t("dashboard.stat.coverage")}
          loading={data.status === "loading"}
          value={coveragePercent(stats.minutes, span)}
          unit={t("unit.percent")}
          note={t("dashboard.stat.coverage.note", { minutes: stats.minutes, span })}
        />
        <Stat
          label={t("dashboard.stat.pressure")}
          loading={data.status === "loading"}
          {...(stats.meanPressureHpa === null ? {} : { value: stats.meanPressureHpa.toFixed(1) })}
          unit={t("unit.hPa")}
        />
        <Stat
          label={t("dashboard.stat.temperature")}
          loading={data.status === "loading"}
          {...(stats.meanTemperatureC === null ? {} : { value: stats.meanTemperatureC.toFixed(1) })}
          unit={t("unit.celsius")}
        />
      </div>

      {data.status === "ready" && data.minutes.length === 0 ? (
        <p>{t("dashboard.empty")}</p>
      ) : (
        <section className="space-y-6">
          <div>
            <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.rate")}</h2>
            <TimeChart
              x={chart.x}
              y={chart.rate}
              label={t("dashboard.chart.rate")}
              unit={t("dashboard.chart.rate.unit")}
            />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.pressure")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.pressure}
                label={t("dashboard.chart.pressure")}
                unit={t("unit.hPa")}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.temperature")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.temperature}
                label={t("dashboard.chart.temperature")}
                unit={t("unit.celsius")}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.amplitude")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.amplitude}
                label={t("dashboard.chart.amplitude")}
                unit={amplitudeUnit(data.minutes) ?? ""}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.live")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.livePercent}
                label={t("dashboard.chart.live")}
                unit={t("unit.percent")}
                height={180}
              />
              <p className="mt-1 text-sm text-secondary">{t("dashboard.chart.live.note")}</p>
            </div>
          </div>
        </section>
      )}

      {station !== null && (
        <StreamScienceSection streamId={streamId} station={station} device={device} />
      )}

      <div className="space-y-2 text-secondary">
        <p>{t("dashboard.uncorrected")}</p>
        <p>{t("dashboard.physicsNote")}</p>
      </div>

      <section>
        <h2 className="mb-3 text-lg font-medium">{t("dashboard.sessions")}</h2>
        <ul className="space-y-1">
          {sessions.map((s) => (
            <li key={s.id} className="font-mono text-sm">
              {t("dashboard.session.started", { time: time(s.startedAt) })}
              {t("ui.separator")}
              {s.endedAt === undefined
                ? t("dashboard.session.active")
                : t("dashboard.session.ended", { time: time(s.endedAt) })}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

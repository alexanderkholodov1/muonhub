"use client";

/**
 * Stream dashboard (spec 0090): the per-minute charged-particle rate as recorded, barometric pressure
 * and temperature, the mean rate with its Poisson uncertainty, data freshness shown apart from the
 * connection, and the recording sessions with their source.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t, type MessageKey } from "@/i18n/t";
import { formatTime } from "@muonhub/app-core/dashboard/format";
import { MINUTE_MS, freshness, minutesToCsv, rangeStats } from "@muonhub/app-core/dashboard/series";
import { LiveWindow } from "./LiveWindow";
import { MinuteCharts } from "./MinuteCharts";
import { SessionDownload } from "./SessionDownload";
import { useStreamMinutes } from "./useStreamMinutes";
import { StreamScienceSection } from "@/features/science/StreamScience";
import { RecordingSection } from "@/features/recordings/RecordingSection";
import { PlaceSection } from "@/features/recordings/PlaceSection";
import { SampledDashboard } from "@/features/seismic/SampledDashboard";
import { isSampledDeviceType } from "@muonhub/app-core/seismic/series";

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

/** The first week of an imported recording, from its sessions; null for a live one. */
function importedDays(
  meta: { stream: v2.Stream; sessions: readonly v2.Session[] } | null,
): { from: string; to: string } | null {
  if (meta === null || meta.stream.origin !== "import" || meta.sessions.length === 0) return null;
  const from = Math.min(...meta.sessions.map((s) => s.startedAt));
  const end = Math.max(...meta.sessions.map((s) => s.endedAt ?? s.startedAt));
  return { from: dayInput(from), to: dayInput(Math.min(end, from + 6 * 86_400_000)) };
}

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
  const [chosenCustom, setCustom] = useState<boolean | null>(null);
  const [days, setDays] = useState<{ from: string; to: string } | null>(null);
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
  // An imported recording lies in the past: its first days are shown, not the last hours.
  const past = meta.status === "ready" ? importedDays(meta.data) : null;
  const custom = chosenCustom ?? past !== null;
  const fromDay = days?.from ?? past?.from ?? dayInput(Date.now() - 7 * 86_400_000);
  const toDay = days?.to ?? past?.to ?? dayInput(Date.now());
  const setFromDay = (from: string): void => setDays({ from, to: toDay });
  const setToDay = (to: string): void => setDays({ from: fromDay, to });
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

  const { stream, station, device, sessions } = meta.data;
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
  const fresh = freshness(stats.lastTs, Date.now());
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

      {stream.origin !== "import" && stream.status !== "stopped" && (
        <LiveWindow streamId={streamId} />
      )}

      <MinuteCharts data={data} />

      {station !== null && (
        <StreamScienceSection streamId={streamId} station={station} device={device} />
      )}

      {station !== null && stream.origin === "import" && (
        <PlaceSection
          stream={stream}
          station={station}
          minutes={data.minutes}
          onMoved={meta.reload}
        />
      )}
      {station !== null && stream.origin !== "import" && (
        <RecordingSection stream={stream} station={station} onChanged={meta.reload} />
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
                : t("dashboard.session.ended", { time: time(s.endedAt) })}{" "}
              <SessionDownload streamId={streamId} session={s} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

"use client";

/**
 * `/live` (spec 0094 FR2): the last hour of every public station that is recording, without an
 * account. It asks once a minute over plain HTTP and only while the page is visible, so visitors
 * never hold a Realtime Database connection (ADR-005).
 */
import React, { useMemo, type ReactNode } from "react";
import Link from "next/link";
import type { v2 } from "@muonhub/shared";
import { TimeChart } from "@/features/dashboard/TimeChart";
import { freshness, rangeStats, toChartData } from "@muonhub/app-core/dashboard/series";
import { useStreamMinutes, type MinuteReader } from "@/features/dashboard/useStreamMinutes";
import { placeText } from "@muonhub/app-core/network/geojson";
import { usePublicStations } from "@/features/network/usePublicStations";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";

/** At most this many charts at once: each one is a request per minute. */
const MAX = 12;

export function LivePage(): ReactNode {
  const stations = usePublicStations();
  const live =
    stations.status === "ready"
      ? stations.data.flatMap((s) => {
          const stream = s.active ? s.streams?.find((x) => !x.history) : undefined;
          return stream === undefined ? [] : [{ station: s, streamId: stream.id }];
        })
      : [];
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="text-4xl font-semibold">{t("livePage.title")}</h1>
        <p className="max-w-3xl text-secondary">{t("livePage.lead")}</p>
      </div>
      {stations.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {stations.status === "error" && <p role="alert">{stations.error}</p>}
      {stations.status === "ready" && live.length === 0 && <p>{t("livePage.none")}</p>}
      <ul className="grid gap-6 lg:grid-cols-2">
        {live.slice(0, MAX).map(({ station, streamId }) => (
          <LiveStation key={station.id} station={station} streamId={streamId} />
        ))}
      </ul>
      {live.length > MAX && (
        <Link className="underline" href="/network">
          {t("livePage.more", { count: live.length - MAX })}
        </Link>
      )}
    </div>
  );
}

function LiveStation({
  station,
  streamId,
}: {
  station: v2.PublicStation;
  streamId: string;
}): ReactNode {
  const provider = useDataProvider();
  const reader = useMemo<MinuteReader | null>(
    () =>
      provider === null
        ? null
        : { readMinutes: (id, query) => provider.readPublicMinutes(id, query) },
    [provider],
  );
  const data = useStreamMinutes(reader, streamId, 1);
  const stats = rangeStats(data.minutes, data.fromTs, data.toTs);
  const chart = toChartData(data.minutes);
  return (
    <li className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="text-lg font-semibold">
        <Link
          className="underline-offset-4 hover:underline"
          href={`/network/station?id=${encodeURIComponent(station.id)}`}
        >
          {station.name}
        </Link>
      </h2>
      <p className="text-secondary">{placeText(station) ?? t("network.hidden")}</p>
      {data.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {data.error !== null && <p role="alert">{data.error}</p>}
      {data.status === "ready" && (
        <>
          <p>
            {stats.meanPerMin === null || stats.sigmaPerMin === null
              ? t("livePage.quiet")
              : t("livePage.rate", {
                  rate: stats.meanPerMin.toFixed(1),
                  sigma: stats.sigmaPerMin.toFixed(1),
                })}{" "}
            <span className="text-secondary">
              {t(`dashboard.freshness.${freshness(stats.lastTs, Date.now())}`)}
            </span>
          </p>
          <TimeChart
            x={chart.x}
            y={chart.rate}
            label={t("dashboard.chart.rate")}
            unit={t("dashboard.chart.rate.unit")}
            height={160}
          />
        </>
      )}
    </li>
  );
}

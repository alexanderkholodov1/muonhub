"use client";

/** `/embed/station?id=` (spec 0102 FR5): one public chart, made to live inside another page. */
import React, { useMemo, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { TimeChart } from "@/features/dashboard/TimeChart";
import { toChartData } from "@muonhub/app-core/dashboard/series";
import { useStreamMinutes, type MinuteReader } from "@/features/dashboard/useStreamMinutes";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t } from "@/i18n/t";

export function EmbedStation(): ReactNode {
  const provider = useDataProvider();
  const id = useSearchParams().get("id") ?? "";
  const station = useResource(
    provider === null || id === "" ? null : `embed:${id}`,
    async () => provider?.getPublicStation(id) ?? null,
  );
  const reader = useMemo<MinuteReader | null>(
    () =>
      provider === null
        ? null
        : { readMinutes: (stream, query) => provider.readPublicMinutes(stream, query) },
    [provider],
  );
  const stream =
    station.status === "ready" ? station.data?.streams?.find((s) => !s.history)?.id : undefined;
  const data = useStreamMinutes(stream === undefined ? null : reader, stream ?? "", 24);
  if (id === "") return <p role="alert">{t("station.missingId")}</p>;
  if (station.status === "error") return <p role="alert">{station.error}</p>;
  if (station.status === "ready" && station.data === null)
    return <p role="alert">{t("network.station.notPublic")}</p>;
  if (station.status !== "ready") return <p role="status">{t("state.loading")}</p>;
  if (stream === undefined) return <p>{t("network.station.noStreams")}</p>;
  const chart = toChartData(data.minutes);
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-semibold">
        <a
          className="underline-offset-4 hover:underline"
          href={`/network/station?id=${encodeURIComponent(id)}`}
          target="_blank"
          rel="noopener"
        >
          {t("embed.title", { station: station.data?.name ?? "" })}
        </a>
      </h1>
      {data.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {data.error !== null && <p role="alert">{data.error}</p>}
      {data.status === "ready" && (
        <TimeChart
          x={chart.x}
          y={chart.rate}
          label={t("dashboard.chart.rate")}
          unit={t("dashboard.chart.rate.unit")}
          height={220}
        />
      )}
      <p className="text-sm text-secondary">{t("embed.note")}</p>
    </div>
  );
}

/** How to use a public station's data elsewhere: the frame, and the addresses of the data. */
export function UseElsewhere({
  stationId,
  streamId,
}: {
  stationId: string;
  streamId: string;
}): ReactNode {
  const base = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL?.replace(/\/$/, "") ?? "";
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const frame = `<iframe src="${origin}/embed/station?id=${stationId}" width="100%" height="340" style="border:0" title="MuonHub"></iframe>`;
  const minutes = `${base}/minutes/${streamId}.json?orderBy="$key"&startAt="${String(Date.UTC(2026, 0, 1))}"&limitToFirst=1440`;
  return (
    <details>
      <summary className="cursor-pointer">{t("embed.use")}</summary>
      <div className="mt-3 space-y-4">
        {(
          [
            ["embed.use.frame", frame],
            ["embed.use.data", minutes],
          ] as const
        ).map(([label, text]) => (
          <label key={label} className="block space-y-1">
            <span>{t(label)}</span>
            <textarea
              readOnly
              rows={3}
              className="block w-full rounded-md border border-border bg-surface p-3 font-mono text-sm"
              value={text}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        ))}
        <p className="text-secondary">{t("embed.use.note")}</p>
      </div>
    </details>
  );
}

"use client";

/** The per-minute data of a public station, without an account (spec 0107 FR4). */
import React, { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MinuteCharts } from "@/features/dashboard/MinuteCharts";
import { useStreamMinutes, type MinuteReader } from "@/features/dashboard/useStreamMinutes";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t, type MessageKey } from "@/i18n/t";
import { placeText } from "./geojson";

const RANGES: ReadonlyArray<{ hours: number; label: MessageKey }> = [
  { hours: 1, label: "dashboard.range.1h" },
  { hours: 24, label: "dashboard.range.24h" },
  { hours: 168, label: "dashboard.range.7d" },
];

function PublicStream({ streamId }: { streamId: string }): ReactNode {
  const provider = useDataProvider();
  const [hours, setHours] = useState(24);
  const reader = useMemo<MinuteReader | null>(
    () =>
      provider === null
        ? null
        : { readMinutes: (id, query) => provider.readPublicMinutes(id, query) },
    [provider],
  );
  const data = useStreamMinutes(reader, streamId, hours);
  return (
    <div className="space-y-8">
      <div role="group" aria-label={t("dashboard.range")} className="flex gap-2">
        {RANGES.map((r) => (
          <button
            key={r.hours}
            aria-pressed={hours === r.hours}
            onClick={() => setHours(r.hours)}
            className={`rounded-md border px-3 py-1.5 ${
              hours === r.hours ? "border-accent text-accent" : "border-border"
            }`}
          >
            {t(r.label)}
          </button>
        ))}
      </div>
      {data.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {data.error !== null && <p role="alert">{data.error}</p>}
      {data.status === "ready" && <MinuteCharts data={data} />}
      <p className="text-secondary">{t("dashboard.uncorrected")}</p>
    </div>
  );
}

export function PublicStationPage(): ReactNode {
  const provider = useDataProvider();
  const id = useSearchParams().get("id") ?? "";
  const [chosen, setChosen] = useState<string | null>(null);
  const station = useResource(
    provider === null || id === "" ? null : `public:${id}`,
    async () => provider?.getPublicStation(id) ?? null,
  );
  if (id === "") return <p role="alert">{t("station.missingId")}</p>;
  if (station.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (station.status === "error") return <p role="alert">{station.error}</p>;
  if (station.data === null) return <p role="alert">{t("network.station.notPublic")}</p>;
  // History streams end in the past, outside the ranges this page offers.
  const streams = (station.data.streams ?? []).filter((s) => !s.history);
  const selected = streams.find((s) => s.id === chosen) ?? streams[0];
  return (
    <div className="space-y-8">
      <div>
        <Link className="text-secondary underline" href="/network">
          {t("nav.network")}
        </Link>
        <h1 className="mt-2 text-4xl font-semibold">{station.data.name}</h1>
        <p className="text-secondary">{placeText(station.data) ?? t("network.hidden")}</p>
      </div>
      {streams.length > 1 && (
        <label className="block space-y-1">
          <span>{t("network.station.detector")}</span>
          <select
            className="block rounded-md border border-border bg-surface px-3 py-2"
            value={selected?.id ?? ""}
            onChange={(e) => setChosen(e.target.value)}
          >
            {streams.map((s, i) => (
              <option key={s.id} value={s.id}>
                {t("network.station.detectorOption", { number: i + 1, type: s.deviceType })}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected === undefined ? (
        <p>{t("network.station.noStreams")}</p>
      ) : (
        <PublicStream key={selected.id} streamId={selected.id} />
      )}
    </div>
  );
}

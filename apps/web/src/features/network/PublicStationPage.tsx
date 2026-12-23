"use client";

/** The per-minute data of a public station, without an account (spec 0107 FR4). */
import React, { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MinuteCharts } from "@/features/dashboard/MinuteCharts";
import { useStreamMinutes, type MinuteReader } from "@/features/dashboard/useStreamMinutes";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useProofsOfConcept } from "@/lib/useProofsOfConcept";
import { UseElsewhere } from "@/features/lab/EmbedStation";
import { useResource } from "@/lib/data/useResource";
import { t, type MessageKey } from "@/i18n/t";
import { ExperimentSummary } from "@/features/stations/ExperimentSummary";
import { placeText } from "@muonhub/app-core/network/geojson";

const RANGES: ReadonlyArray<{ hours: number; label: MessageKey }> = [
  { hours: 1, label: "dashboard.range.1h" },
  { hours: 24, label: "dashboard.range.24h" },
  { hours: 168, label: "dashboard.range.7d" },
];

const DAY_MS = 86_400_000;

/** An imported recording: up to 7 days from the chosen one, of the days it holds. */
function PastRecording({ streamId }: { streamId: string }): ReactNode {
  const provider = useDataProvider();
  const [chosen, setChosen] = useState<string | null>(null);
  const days = useResource(provider === null ? null : `days:${streamId}`, async () => {
    if (provider === null) return [];
    const page = await provider.listDaySummaries(streamId, "2010-01-01", "2100-01-01", {
      limit: 100,
    });
    return page.items.map((d) => d.day);
  });
  const reader = useMemo<MinuteReader | null>(
    () =>
      provider === null
        ? null
        : { readMinutes: (id, query) => provider.readPublicMinutes(id, query) },
    [provider],
  );
  const list = days.status === "ready" ? days.data : [];
  const first = chosen ?? list[0];
  const from = first === undefined ? null : Date.parse(`${first}T00:00:00Z`);
  const last = list[list.length - 1];
  const end = last === undefined ? 0 : Date.parse(`${last}T00:00:00Z`) + DAY_MS;
  const data = useStreamMinutes(
    from === null ? null : reader,
    streamId,
    24,
    undefined,
    from === null ? null : { fromTs: from, toTs: Math.min(end, from + 7 * DAY_MS) },
  );
  if (days.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (days.status === "error") return <p role="alert">{days.error}</p>;
  if (first === undefined) return <p>{t("experiment.none")}</p>;
  return (
    <div className="space-y-8">
      {end - Date.parse(`${list[0] ?? first}T00:00:00Z`) > 7 * DAY_MS && (
        <label className="block space-y-1">
          <span>{t("experiment.day.from")}</span>
          <select
            className="block rounded-md border border-border bg-surface px-3 py-2"
            value={first}
            onChange={(e) => setChosen(e.target.value)}
          >
            {list.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      )}
      {data.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {data.error !== null && <p role="alert">{data.error}</p>}
      {data.status === "ready" && <MinuteCharts data={data} />}
      <p className="text-secondary">{t("dashboard.uncorrected")}</p>
    </div>
  );
}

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
  const proofs = useProofsOfConcept();
  const [chosen, setChosen] = useState<string | null>(null);
  const station = useResource(
    provider === null || id === "" ? null : `public:${id}`,
    async () => provider?.getPublicStation(id) ?? null,
  );
  if (id === "") return <p role="alert">{t("station.missingId")}</p>;
  if (station.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (station.status === "error") return <p role="alert">{station.error}</p>;
  if (station.data === null) return <p role="alert">{t("network.station.notPublic")}</p>;
  // A station's history streams end in the past, outside the ranges this page offers.
  const { experiment } = station.data;
  // An experiment's page shows its imported recordings too (spec 0110).
  const streams = (station.data.streams ?? []).filter(
    (s) => experiment !== undefined || !s.history,
  );
  const selected = streams.find((s) => s.id === chosen) ?? streams[0];
  return (
    <div className="space-y-8">
      <div>
        <Link className="text-secondary underline" href="/network">
          {t("nav.network")}
        </Link>
        {experiment !== undefined && <p className="mt-2 text-secondary">{t("experiment.kind")}</p>}
        <h1 className="mt-2 text-4xl font-semibold">{station.data.name}</h1>
        <p className="text-secondary">{placeText(station.data) ?? t("network.hidden")}</p>
      </div>
      {experiment !== undefined && <ExperimentSummary experiment={experiment} />}
      {streams.length > 1 && (
        <label className="block space-y-1">
          <span>
            {t(experiment === undefined ? "network.station.detector" : "experiment.recording")}
          </span>
          <select
            className="block rounded-md border border-border bg-surface px-3 py-2"
            value={selected?.id ?? ""}
            onChange={(e) => setChosen(e.target.value)}
          >
            {streams.map((s, i) => (
              <option key={s.id} value={s.id}>
                {t(
                  experiment === undefined
                    ? "network.station.detectorOption"
                    : "experiment.recordingOption",
                  { number: i + 1, type: s.deviceType },
                )}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected === undefined ? (
        <p>{t(experiment === undefined ? "network.station.noStreams" : "experiment.none")}</p>
      ) : selected.history ? (
        <PastRecording key={selected.id} streamId={selected.id} />
      ) : (
        <PublicStream key={selected.id} streamId={selected.id} />
      )}
      {proofs && selected !== undefined && <UseElsewhere stationId={id} streamId={selected.id} />}
    </div>
  );
}

"use client";

/**
 * The stream dashboard of a sampled stream (spec 0097 FR12): per-minute seismic features per
 * channel, coverage of complete minutes, and the event catalogue of the range. Raw samples stay on
 * the station; only derived features are shown here.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import { Stat } from "@muonhub/ui";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { t, type MessageKey } from "@/i18n/t";
import { formatTime } from "@muonhub/app-core/dashboard/format";
import { TimeChart } from "@/features/dashboard/TimeChart";
import {
  MINUTE_MS,
  SAMPLED_FEATURES,
  channelsOf,
  featureSeries,
  sampledCoverage,
  type SampledFeature,
} from "@muonhub/app-core/seismic/series";
import { useRange } from "./useRange";

const RANGES: ReadonlyArray<{ hours: number; label: MessageKey }> = [
  { hours: 1, label: "dashboard.range.1h" },
  { hours: 6, label: "dashboard.range.6h" },
  { hours: 24, label: "dashboard.range.24h" },
  { hours: 168, label: "dashboard.range.7d" },
];

const FEATURE_LABEL: Record<SampledFeature, MessageKey> = {
  bandRms: "seismic.feature.bandRms",
  rms: "seismic.feature.rms",
  peak: "seismic.feature.peak",
  mean: "seismic.feature.mean",
  triggers: "seismic.feature.triggers",
};

export function SampledDashboard(props: {
  streamId: string;
  title: string;
  station: { id: string; name: string } | null;
}): ReactNode {
  const provider = useDataProvider();
  const [hours, setHours] = useState(24);
  const [feature, setFeature] = useState<SampledFeature>("bandRms");
  const [toTs] = useState(() => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
  const fromTs = toTs - hours * 3_600_000;
  const key = provider === null ? null : props.streamId;
  const minutes = useRange(
    key === null ? null : `sampled:${key}`,
    (q) => (provider as NonNullable<typeof provider>).readSampledMinutes(props.streamId, q),
    fromTs,
    toTs,
  );
  const events = useRange(
    key === null ? null : `events:${key}`,
    (q) => (provider as NonNullable<typeof provider>).readSeismicEvents(props.streamId, q),
    fromTs,
    toTs,
  );
  const records = minutes.data ?? [];
  const channels = channelsOf(records);

  return (
    <div className="space-y-8">
      <div>
        {props.station !== null && (
          <Link className="text-secondary underline" href={`/app/station?id=${props.station.id}`}>
            {props.station.name}
          </Link>
        )}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{props.title}</h1>
        <p className="mt-3 text-secondary">{t("seismic.dashboard.intro")}</p>
        <Link
          className="mt-3 inline-block underline"
          href={`/app/seismic?seismic=${props.streamId}`}
        >
          {t("seismic.dashboard.compare")}
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <div role="group" aria-label={t("dashboard.range")} className="flex gap-2">
          {RANGES.map((r) => (
            <button
              key={r.hours}
              aria-pressed={hours === r.hours}
              onClick={() => setHours(r.hours)}
              className={`rounded-md border px-3 py-1.5 ${hours === r.hours ? "border-accent text-accent" : "border-border"}`}
            >
              {t(r.label)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          {t("seismic.feature")}
          <select
            value={feature}
            onChange={(e) => setFeature(e.target.value as SampledFeature)}
            className="rounded-md border border-border bg-surface px-2 py-1"
          >
            {SAMPLED_FEATURES.map((f) => (
              <option key={f} value={f}>
                {t(FEATURE_LABEL[f])}
              </option>
            ))}
          </select>
        </label>
      </div>

      {minutes.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {minutes.status === "error" && (
        <div role="alert">
          <p>{minutes.error}</p>
          <button className="mt-2 underline" onClick={minutes.reload}>
            {t("state.retry")}
          </button>
        </div>
      )}
      {minutes.status === "ready" && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat
              label={t("seismic.coverage")}
              value={`${sampledCoverage(records, fromTs, toTs).toFixed(1)} %`}
            />
            <Stat label={t("seismic.minutes")} value={String(records.length)} />
            <Stat
              label={t("seismic.events")}
              value={events.status === "ready" ? String(events.data.length) : "—"}
            />
          </div>
          {records.length === 0 ? (
            <p>{t("seismic.noData")}</p>
          ) : (
            channels.map((c) => {
              const s = featureSeries(records, c, feature, fromTs, toTs);
              return (
                <section key={c} aria-label={t("seismic.channel", { channel: c })}>
                  <h2 className="mb-2 text-xl font-semibold">
                    {t("seismic.channel", { channel: c })}
                  </h2>
                  <TimeChart
                    x={s.x}
                    y={s.y}
                    label={t(FEATURE_LABEL[feature])}
                    unit={
                      feature === "triggers" ? t("seismic.unit.onsets") : t("seismic.unit.counts")
                    }
                  />
                </section>
              );
            })
          )}
          <p className="text-secondary">{t("seismic.absentNote")}</p>
        </>
      )}

      <section aria-labelledby="catalogue-heading">
        <h2 id="catalogue-heading" className="mb-2 text-xl font-semibold">
          {t("seismic.catalogue")}
        </h2>
        <p className="mb-3 text-secondary">{t("seismic.catalogue.note")}</p>
        {events.status === "loading" && <p role="status">{t("state.loading")}</p>}
        {events.status === "error" && <p role="alert">{events.error}</p>}
        {events.status === "ready" &&
          (events.data.length === 0 ? (
            <p>{t("seismic.catalogue.empty")}</p>
          ) : (
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th scope="col">{t("seismic.catalogue.onset")}</th>
                  <th scope="col">{t("seismic.catalogue.channel")}</th>
                  <th scope="col">{t("seismic.catalogue.duration")}</th>
                  <th scope="col">{t("seismic.catalogue.peak")}</th>
                  <th scope="col">{t("seismic.catalogue.ratio")}</th>
                </tr>
              </thead>
              <tbody>
                {events.data.map((e) => (
                  <tr key={`${e.onsetTs}-${e.channel}`}>
                    <td>{formatTime(e.onsetTs)}</td>
                    <td>{e.channel}</td>
                    <td>
                      {t("seismic.catalogue.seconds", { value: (e.durationMs / 1000).toFixed(1) })}
                      {e.truncated ? ` ${t("seismic.catalogue.truncated")}` : ""}
                    </td>
                    <td>{e.peak.toFixed(1)}</td>
                    <td>{e.maxRatio.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </section>
    </div>
  );
}

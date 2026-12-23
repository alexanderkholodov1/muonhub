"use client";

/**
 * External data beside a muon stream (spec 0100 FR5): space weather (Kp, Dst, storms) and neutron
 * monitors next to the stream's rate, Forbush-decrease detection on both, and an exploratory
 * correlation that accounts for autocorrelation. Sources a browser may not fetch are read from the
 * file the person downloads from the source's own site.
 */
import React, { useState, type ChangeEvent, type ReactNode } from "react";
import {
  ExternalDataError,
  HOUR_MS,
  SOURCES,
  detectForbushDecreases,
  fetchDonkiGst,
  fetchSwpcKp,
  relativeToMedian,
  type ExternalEvent,
  type ExternalSeries,
  type SourceId,
} from "@muonhub/external-data";
import { correlationTest, crossCorrelation } from "@muonhub/physics";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { listReadableStreams, readMinutes } from "@muonhub/app-core/science/data";
import { SvgChart, type ChartSeries } from "@/features/science/SvgChart";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { muonRate, pairByTime, readExternalFile, within } from "@muonhub/app-core/external/compute";

const DAY_MS = 86_400_000;
const box = "rounded-md border border-border bg-surface px-2 py-1";
const dayInput = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const fmt = (v: number | undefined, digits = 3): string =>
  v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(digits);

const browserFetch = (url: string) => fetch(url);

export function ExternalPage(): ReactNode {
  const provider = useDataProvider();
  const streams = useResource(provider === null ? null : "external:streams", async () =>
    provider === null ? [] : listReadableStreams(provider),
  );
  const [streamId, setStreamId] = useState("");
  const [from, setFrom] = useState(dayInput(Date.now() - 7 * DAY_MS));
  const [to, setTo] = useState(dayInput(Date.now() + DAY_MS));
  const [series, setSeries] = useState<ExternalSeries[]>([]);
  const [events, setEvents] = useState<ExternalEvent[]>([]);
  const [used, setUsed] = useState<SourceId[]>([]);
  const [chosen, setChosen] = useState(0);
  const [muon, setMuon] = useState<{
    minutes: { ts: number; n: number; liveMs?: number }[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromTs = Date.parse(`${from}T00:00:00Z`);
  const toTs = Date.parse(`${to}T00:00:00Z`);

  const run = async (op: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await op();
    } catch (e) {
      setError(e instanceof ExternalDataError ? t(`external.error.${e.code}`) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const addSeries = (s: readonly ExternalSeries[], e: readonly ExternalEvent[]): void => {
    setSeries((prev) => [
      ...prev.filter((p) => !s.some((n) => n.source === p.source && n.key === p.key)),
      ...s,
    ]);
    setEvents((prev) => [...prev.filter((p) => !e.some((n) => n.id === p.id)), ...e]);
    setUsed((prev) => [
      ...new Set([...prev, ...s.map((x) => x.source), ...e.map((x) => x.source)]),
    ]);
  };

  const loadStream = (): Promise<void> =>
    run(async () => {
      if (provider === null || streamId === "") return;
      const m = await readMinutes(provider, streamId, fromTs, toTs);
      setMuon({
        minutes: m.map((x) => ({
          ts: x.ts,
          n: x.n,
          ...(x.liveMs === undefined ? {} : { liveMs: x.liveMs }),
        })),
      });
    });

  const loadFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (file === undefined) return;
    void run(async () => {
      const r = readExternalFile(await file.text());
      addSeries(r.series, r.events);
    });
  };

  const selected = series[chosen] ?? series[0];
  const binMs = selected?.cadenceMs ?? HOUR_MS;
  const rate = muon === null ? [] : muonRate(muon.minutes, fromTs, toTs, binMs);
  const ext = selected === undefined ? [] : within(selected.points, fromTs, toTs);
  const muonFd = detectForbushDecreases(rate, { thresholdPct: 1 });
  const nominal = muon?.minutes.some((m) => m.liveMs === undefined) === true;
  const extFd = selected?.source === "nmdb" ? detectForbushDecreases(ext) : [];
  const paired = pairByTime(rate, ext);
  const corr = paired.x.length >= 5 ? correlationTest(paired.x, paired.y) : null;
  const lags =
    paired.x.length >= 5 ? crossCorrelation(paired.starts, paired.x, paired.y, binMs, 8) : null;

  const vLines = [
    ...events
      .filter((e) => e.start >= fromTs && e.start < toTs)
      .map((e) => ({ x: e.start, label: t("external.storm", { kp: fmt(e.maxKp, 1) }) })),
    ...muonFd.map((d) => ({ x: d.crossing, label: t("external.fdMuon") })),
    ...extFd.map((d) => ({ x: d.crossing, label: t("external.fdExternal") })),
  ];
  const relative: ChartSeries[] = [
    ...(rate.length > 0
      ? [
          {
            label: t("external.muonRate"),
            kind: "line" as const,
            gapX: binMs * 1.5,
            points: relativeToMedian(rate).map((p) => ({ x: p.t, y: p.v })),
          },
        ]
      : []),
    ...(selected?.source === "nmdb" && ext.length > 0
      ? [
          {
            label: selected.key,
            kind: "line" as const,
            gapX: binMs * 1.5,
            points: relativeToMedian(ext).map((p) => ({ x: p.t, y: p.v })),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t("external.title")}</h1>
        <p className="text-secondary">{t("external.lead")}</p>
        <p role="note" className="rounded-md border border-border p-3 text-sm">
          {t("external.notice")}
          {nominal && ` ${t("external.nominal")}`}
        </p>
      </div>

      <section className="flex flex-wrap items-end gap-4" aria-label={t("external.streamSection")}>
        <label className="flex flex-col gap-1">
          {t("external.stream")}
          <select value={streamId} onChange={(e) => setStreamId(e.target.value)} className={box}>
            <option value="">{t("external.noStream")}</option>
            {(streams.status === "ready" ? streams.data : []).map((s) => (
              <option key={s.streamId} value={s.streamId}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          {t("external.from")}
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={box}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("external.to")}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={box} />
        </label>
        <button
          type="button"
          disabled={busy || streamId === ""}
          onClick={() => void loadStream()}
          className="rounded-md border border-accent px-3 py-1.5 text-accent"
        >
          {t("external.loadStream")}
        </button>
      </section>

      <section className="space-y-3" aria-labelledby="sources">
        <h2 id="sources" className="text-xl font-semibold">
          {t("external.sources")}
        </h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(async () => addSeries([await fetchSwpcKp(browserFetch)], []))}
            className="rounded-md border border-border px-3 py-1.5"
          >
            {t("external.fetchKp")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => addSeries([], await fetchDonkiGst(fromTs, toTs, browserFetch)))
            }
            className="rounded-md border border-border px-3 py-1.5"
          >
            {t("external.fetchStorms")}
          </button>
        </div>
        <label className="flex flex-col gap-1">
          {t("external.file")}
          <input
            type="file"
            accept=".json,.txt,.dat,.html,text/plain,application/json"
            onChange={loadFile}
          />
        </label>
        <ul className="list-disc pl-6 text-sm text-secondary">
          {SOURCES.filter((s) => !s.browser).map((s) => (
            <li key={s.id}>
              <a className="underline" href={s.downloadPage} target="_blank" rel="noreferrer">
                {s.name}
              </a>
            </li>
          ))}
        </ul>
        {series.length > 0 && (
          <label className="flex flex-col gap-1">
            {t("external.compareWith")}
            <select
              value={chosen}
              onChange={(e) => setChosen(Number(e.target.value))}
              className={`${box} w-fit`}
            >
              {series.map((s, i) => (
                <option key={`${s.source}:${s.key}`} value={i}>
                  {t("external.seriesOption", {
                    key: s.key,
                    points: s.points.length,
                    skipped: s.skipped,
                  })}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {busy && <p role="status">{t("state.loading")}</p>}
      {error !== null && <p role="alert">{error}</p>}

      {(relative.length > 0 || vLines.length > 0) && (
        <SvgChart
          title={t("external.chartRelative")}
          xLabel={t("external.time")}
          yLabel={t("external.percent")}
          timeX
          series={relative}
          vLines={vLines}
        />
      )}
      {selected !== undefined && selected.source !== "nmdb" && ext.length > 0 && (
        <SvgChart
          title={selected.key}
          xLabel={t("external.time")}
          yLabel={selected.unit}
          timeX
          series={[
            {
              label: selected.key,
              kind: selected.source === "kyotoDst" ? "line" : "bars",
              points: ext.map((p) => ({ x: p.t, y: p.v })),
            },
          ]}
          vLines={vLines}
        />
      )}

      {muon !== null && selected !== undefined && (
        <section className="space-y-2" aria-labelledby="corr">
          <h2 id="corr" className="text-xl font-semibold">
            {t("external.correlation")}
          </h2>
          {corr?.r === undefined ? (
            <p>{t("external.tooFew", { n: paired.x.length })}</p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
              <dt className="text-secondary">{t("external.r")}</dt>
              <dd>{fmt(corr.r)}</dd>
              <dt className="text-secondary">{t("external.nEff")}</dt>
              <dd>{t("external.nEffValue", { n: corr.n, neff: fmt(corr.nEff, 1) })}</dd>
              <dt className="text-secondary">{t("external.p")}</dt>
              <dd>{corr.status === "ok" ? fmt(corr.pValue, 4) : t("external.pNotComputable")}</dd>
              <dt className="text-secondary">{t("external.bestLag")}</dt>
              <dd>
                {lags?.best === undefined
                  ? "—"
                  : t("external.lagValue", {
                      hours: (lags.best.lag * binMs) / HOUR_MS,
                      r: fmt(lags.best.r),
                      tried: lags.tried,
                    })}
              </dd>
            </dl>
          )}
          <p className="text-sm text-secondary">{t("external.correlationNote")}</p>
          {muonFd.length > 0 && (
            <p>
              {t("external.fdFound", {
                count: muonFd.length,
                depth: fmt(Math.max(...muonFd.map((d) => d.depthPct)), 1),
              })}
            </p>
          )}
        </section>
      )}

      {used.length > 0 && (
        <section aria-labelledby="cite" className="space-y-1 text-sm">
          <h2 id="cite" className="text-lg font-semibold">
            {t("external.citations")}
          </h2>
          {SOURCES.filter((s) => used.includes(s.id)).map((s) => (
            <p key={s.id}>{s.citation}</p>
          ))}
        </section>
      )}
    </div>
  );
}

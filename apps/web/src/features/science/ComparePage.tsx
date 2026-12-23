"use client";

/**
 * `/app/compare` (spec 0095 FR15): two or more streams or views of streams, aligned on common
 * bins, normalized, drawn as overlay / ratio / difference / scatter / Bland–Altman / diurnal /
 * rolling correlation, with the statistics, the parameter card and exports. Correlations are
 * exploratory, never predictions.
 */
import React, { useRef, useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t, type MessageKey } from "@/i18n/t";
import { CardPanel } from "./CardPanel";
import {
  compare,
  type ChartKind,
  type CompareNormalization,
  type CompareResult,
} from "@muonhub/app-core/science/compute";
import {
  HOUR_MS,
  MINUTE_MS,
  listReadableStreams,
  loadRecipeInput,
  viewOptions,
  type StreamOption,
  type ViewOption,
} from "@muonhub/app-core/science/data";
import { appBuild } from "@/lib/build";
import { SvgChart, type ChartSeries } from "./SvgChart";

const RANGES = [24, 72, 168, 720] as const;
const BINS = [1, 10, 60, 1440] as const;
const KINDS: readonly ChartKind[] = [
  "overlay",
  "ratio",
  "difference",
  "scatter",
  "blandAltman",
  "diurnal",
  "rolling",
];
const NORMS: readonly CompareNormalization[] = ["rate", "area", "baseline"];

interface Selection {
  streamId: string;
  viewId: string;
}

const fmt = (v: number | undefined, digits = 3): string =>
  v === undefined || !Number.isFinite(v) ? "—" : Number(v.toPrecision(digits)).toString();

function chartFor(
  kind: ChartKind,
  r: CompareResult,
  labels: readonly string[],
): {
  series: ChartSeries[];
  xLabel: string;
  yLabel: string;
  timeX: boolean;
  hLines?: { y: number; label: string }[];
} {
  const gap = r.binMs * 1.5;
  switch (kind) {
    case "overlay":
      return {
        series: r.series.map((s, i) => ({
          label: labels[i] ?? "",
          kind: "line",
          gapX: gap,
          points: s.map((p) => ({ x: p.start, y: p.value, err: p.sigma })),
        })),
        xLabel: t("science.axis.timeUtc"),
        yLabel: r.unit,
        timeX: true,
      };
    case "ratio":
      return {
        series: [
          {
            label: `${labels[0]} / ${labels[1]}`,
            kind: "line",
            gapX: gap,
            points: r.ratio.map((p) => ({ x: p.start, y: p.value, err: p.sigma })),
          },
        ],
        xLabel: t("science.axis.timeUtc"),
        yLabel: t("science.axis.ratio"),
        timeX: true,
      };
    case "difference":
      return {
        series: [
          {
            label: `${labels[0]} − ${labels[1]}`,
            kind: "line",
            gapX: gap,
            points: r.difference.map((p) => ({ x: p.start, y: p.value, err: p.sigma })),
          },
        ],
        xLabel: t("science.axis.timeUtc"),
        yLabel: r.unit,
        timeX: true,
        hLines: [{ y: 0, label: "0" }],
      };
    case "scatter":
      return {
        series: [
          {
            label: `${labels[1]} vs ${labels[0]}`,
            kind: "points",
            points: (r.series[0] ?? []).map((p, i) => ({
              x: p.value,
              y: r.series[1]?.[i]?.value ?? NaN,
            })),
          },
        ],
        xLabel: `${labels[0]} (${r.unit})`,
        yLabel: `${labels[1]} (${r.unit})`,
        timeX: false,
      };
    case "blandAltman": {
      const ba = r.blandAltman;
      return {
        series: [
          {
            label: t("science.chart.blandAltman"),
            kind: "points",
            points: ba.points.map((p) => ({ x: p.mean, y: p.diff })),
          },
        ],
        xLabel: t("science.axis.meanOfTwo"),
        yLabel: t("science.axis.difference"),
        timeX: false,
        hLines:
          ba.bias === undefined
            ? []
            : [
                { y: ba.bias, label: t("science.stat.bias") },
                { y: ba.lower as number, label: "−1.96 SD" },
                { y: ba.upper as number, label: "+1.96 SD" },
              ],
      };
    }
    case "diurnal":
      return {
        series: r.diurnal.map((bins, i) => ({
          label: labels[i] ?? "",
          kind: "line",
          points: bins.flatMap((b) =>
            b.relative === undefined
              ? []
              : [{ x: b.hour, y: b.relative, err: b.relativeSigma ?? 0 }],
          ),
        })),
        xLabel: t("science.axis.hourOfDay"),
        yLabel: t("science.axis.relative"),
        timeX: false,
        hLines: [{ y: 1, label: "1" }],
      };
    case "rolling":
      return {
        series: [
          {
            label: t("science.chart.rolling"),
            kind: "line",
            gapX: gap,
            points: r.rolling.flatMap((p) => (p.r === undefined ? [] : [{ x: p.start, y: p.r }])),
          },
        ],
        xLabel: t("science.axis.timeUtc"),
        yLabel: "r",
        timeX: true,
        hLines: [{ y: 0, label: "0" }],
      };
  }
}

export function ComparePage(): ReactNode {
  const provider = useDataProvider();
  const streams = useResource<StreamOption[]>(
    provider === null ? null : "compare-streams",
    async () => {
      if (provider === null) throw new Error("no provider");
      return listReadableStreams(provider);
    },
  );
  const [views, setViews] = useState<Record<string, ViewOption[]>>({});
  const [selection, setSelection] = useState<Selection[]>([]);
  const [hours, setHours] = useState<number>(72);
  const [binMinutes, setBinMinutes] = useState<number>(60);
  const [norm, setNorm] = useState<CompareNormalization>("rate");
  const [liveTime, setLiveTime] = useState(true);
  const [kind, setKind] = useState<ChartKind>("overlay");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ r: CompareResult; labels: string[] } | null>(null);
  const chart = useRef<SVGSVGElement | null>(null);

  if (streams.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (streams.status === "error") return <p role="alert">{streams.error}</p>;
  const options = streams.data;

  async function toggle(streamId: string, on: boolean): Promise<void> {
    if (!on) {
      setSelection((s) => s.filter((x) => x.streamId !== streamId));
      return;
    }
    setSelection((s) => [...s, { streamId, viewId: "raw" }]);
    if (views[streamId] === undefined && provider !== null) {
      try {
        const list = await provider.listViews(streamId);
        setViews((v) => ({ ...v, [streamId]: viewOptions(list.items) }));
      } catch (e) {
        setError(errorMessage(e));
      }
    }
  }

  async function run(): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setError(null);
    try {
      const toTs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const fromTs = toTs - hours * HOUR_MS;
      const inputs = await Promise.all(
        selection.map(async (sel) => {
          const stream = options.find((o) => o.streamId === sel.streamId) as StreamOption;
          const view = (views[sel.streamId] ?? []).find((v) => v.id === sel.viewId) ?? {
            id: "raw",
            name: "Raw",
            steps: [] as v2.RecipeStep[],
          };
          const needHours = view.steps.some((s) => s.kind === "amplitudeThreshold");
          const data = await loadRecipeInput(provider, stream, fromTs, toTs, needHours);
          return {
            label: `${stream.label} · ${view.name}`,
            streamId: stream.streamId,
            viewId: view.id,
            ...(view.version === undefined ? {} : { viewVersion: view.version }),
            steps: view.steps,
            ...(stream.device === null ? {} : { areaCm2: stream.device.geometry.activeAreaCm2 }),
            data,
          };
        }),
      );
      const r = compare(inputs, {
        binMinutes,
        normalization: norm,
        liveTime,
        minCoverage: 0.5,
        maxLagBins: 24,
        rollingBins: Math.max(6, Math.round((24 * 60) / binMinutes)),
        offsetMinutes: offset,
        createdAt: Date.now(),
        ...(appBuild() === undefined ? {} : { build: appBuild() as string }),
      });
      setResult({ r, labels: inputs.map((i) => i.label) });
    } catch (e) {
      setError(errorMessage(e));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  const control = "rounded-md border border-border bg-surface px-2 py-1";
  const chosen = (streamId: string): Selection | undefined =>
    selection.find((s) => s.streamId === streamId);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">{t("science.compare.title")}</h1>
      <p className="text-secondary">{t("science.compare.intro")}</p>

      <fieldset className="space-y-2 rounded-md border border-border p-4">
        <legend className="px-1">{t("science.compare.streams")}</legend>
        {options.length === 0 && <p>{t("science.noStreams")}</p>}
        {options.map((o) => {
          const sel = chosen(o.streamId);
          return (
            <div key={o.streamId} className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sel !== undefined}
                  onChange={(e) => void toggle(o.streamId, e.target.checked)}
                />
                {o.label}
              </label>
              {sel !== undefined && (
                <label className="flex items-center gap-2 text-sm">
                  {t("science.view")}
                  <select
                    className={control}
                    value={sel.viewId}
                    onChange={(e) =>
                      setSelection((s) =>
                        s.map((x) =>
                          x.streamId === o.streamId ? { ...x, viewId: e.target.value } : x,
                        ),
                      )
                    }
                  >
                    {(views[o.streamId] ?? [{ id: "raw", name: "Raw", steps: [] }]).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          );
        })}
      </fieldset>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col text-sm">
          {t("science.range")}
          <select
            className={control}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          >
            {RANGES.map((h) => (
              <option key={h} value={h}>
                {t("science.range.hours", { hours: h })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm">
          {t("science.bin")}
          <select
            className={control}
            value={binMinutes}
            onChange={(e) => setBinMinutes(Number(e.target.value))}
          >
            {BINS.map((b) => (
              <option key={b} value={b}>
                {t("science.bin.minutes", { minutes: b })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-sm">
          {t("science.normalization")}
          <select
            className={control}
            value={norm}
            onChange={(e) => setNorm(e.target.value as CompareNormalization)}
          >
            {NORMS.map((n) => (
              <option key={n} value={n}>
                {t(`science.normalization.${n}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={liveTime}
            onChange={(e) => setLiveTime(e.target.checked)}
          />
          {t("science.liveTime")}
        </label>
        <label className="flex flex-col text-sm">
          {t("science.offset")}
          <input
            className={`${control} w-24`}
            type="number"
            value={offset}
            onChange={(e) => setOffset(Number(e.target.value))}
          />
        </label>
        <button
          className="rounded-md border border-accent px-4 py-2 text-accent disabled:opacity-50"
          disabled={busy || selection.length < 2}
          onClick={() => void run()}
        >
          {busy ? t("state.loading") : t("science.compare.run")}
        </button>
      </div>
      {selection.length < 2 && (
        <p className="text-sm text-secondary">{t("science.compare.pickTwo")}</p>
      )}
      {error !== null && <p role="alert">{error}</p>}

      {result !== null && (
        <>
          <div role="group" aria-label={t("science.chartKind")} className="flex flex-wrap gap-2">
            {KINDS.map((k) => (
              <button
                key={k}
                aria-pressed={kind === k}
                className={`rounded-md border px-3 py-1.5 ${kind === k ? "border-accent text-accent" : "border-border"}`}
                onClick={() => setKind(k)}
              >
                {t(`science.chart.${k}` as MessageKey)}
              </button>
            ))}
          </div>
          {(() => {
            const c = chartFor(kind, result.r, result.labels);
            return <SvgChart ref={chart} title={t(`science.chart.${kind}` as MessageKey)} {...c} />;
          })()}
          <StatsPanel r={result.r} />
          {result.r.notes.length > 0 && (
            <ul className="list-disc pl-6 text-sm text-secondary">
              {result.r.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <CardPanel
            card={result.r.card}
            name={`muonhub-compare-${new Date(result.r.card.createdAt).toISOString().slice(0, 16).replace(":", "")}`}
            header={[
              "bin_start_utc",
              ...result.labels.flatMap((l) => [`${l} value`, `${l} sigma`, `${l} counts`]),
            ]}
            rows={result.r.starts.map((s, i) => [
              new Date(s).toISOString(),
              ...result.r.series.flatMap((ser) => [ser[i]?.value, ser[i]?.sigma, ser[i]?.counts]),
            ])}
            data={{
              unit: result.r.unit,
              starts: result.r.starts,
              series: result.r.series,
              stats: statsOf(result.r),
            }}
            chart={chart}
          />
        </>
      )}
      <p className="text-sm text-secondary">{t("science.honesty")}</p>
    </div>
  );
}

function statsOf(r: CompareResult): Record<string, unknown> {
  return {
    bins: r.starts.length,
    absentBins: r.absentBins,
    pearson: { r: r.pearson.r, nEff: r.pearson.nEff, p: r.pearson.pValue },
    spearman: { r: r.spearman.r, nEff: r.spearman.nEff, p: r.spearman.pValue },
    bestLag: r.lag.best,
    chi2: { chi2: r.chi2.chi2, dof: r.chi2.dof, p: r.chi2.pValue, scale: r.chi2.scale },
    blandAltman: {
      bias: r.blandAltman.bias,
      sd: r.blandAltman.sd,
      lower: r.blandAltman.lower,
      upper: r.blandAltman.upper,
    },
  };
}

function StatsPanel({ r }: { r: CompareResult }): ReactNode {
  const row = (label: string, value: string): ReactNode => (
    <div className="flex justify-between gap-4 border-b border-border py-1">
      <dt className="text-secondary">{label}</dt>
      <dd className="font-mono tabular-nums">{value}</dd>
    </div>
  );
  return (
    <section className="rounded-md border border-border bg-surface p-4">
      <h2 className="mb-2 text-lg font-medium">{t("science.stats.title")}</h2>
      <dl className="grid gap-x-8 md:grid-cols-2">
        {row(
          t("science.stat.bins"),
          `${r.starts.length} (${t("science.stat.absent", { count: r.absentBins })})`,
        )}
        {row(t("science.stat.binWidth"), `${r.binMs / MINUTE_MS} min`)}
        {row(
          "Pearson r",
          `${fmt(r.pearson.r)} · n_eff ${fmt(r.pearson.nEff)} · p ${fmt(r.pearson.pValue, 2)}`,
        )}
        {row(
          "Spearman ρ",
          `${fmt(r.spearman.r)} · n_eff ${fmt(r.spearman.nEff)} · p ${fmt(r.spearman.pValue, 2)}`,
        )}
        {row(
          t("science.stat.bestLag"),
          r.lag.best === undefined
            ? "—"
            : t("science.stat.bestLagValue", {
                lag: r.lag.best.lag,
                r: fmt(r.lag.best.r),
                tried: r.lag.tried,
              }),
        )}
        {row(
          "χ² / dof",
          r.chi2.chi2 === undefined
            ? "—"
            : `${fmt(r.chi2.chi2)} / ${r.chi2.dof} · p ${fmt(r.chi2.pValue, 2)} · scale ${fmt(r.chi2.scale)}`,
        )}
        {row(
          t("science.stat.bias"),
          `${fmt(r.blandAltman.bias)} [${fmt(r.blandAltman.lower)}, ${fmt(r.blandAltman.upper)}]`,
        )}
      </dl>
      <p className="mt-2 text-sm text-secondary">{t("science.stats.note")}</p>
    </section>
  );
}

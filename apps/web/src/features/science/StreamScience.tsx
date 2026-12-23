"use client";

/**
 * Science panels of the stream dashboard (spec 0095 FR19): views side by side (the raw view and
 * stored filtered views, new views from a recipe, labelled materialization on explicit request),
 * the amplitude spectrum from the hourly histograms with its MPV fit, and data-quality statistics.
 */
import React, { useRef, useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { v2 as dp } from "@muonhub/data-provider";
import {
  PHYSICS_VERSION,
  applyRecipe,
  binSeries,
  binZScores,
  fitMpv,
  makeCard,
  moyalPdf,
  qualityStats,
  rollingStats,
  type RecipeResult,
} from "@muonhub/physics";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { useAuth } from "@/features/auth/AuthProvider";
import { canManageDevicesAndStreams, resolveStationRole } from "@/features/stations/resolve-role";
import { CardPanel } from "./CardPanel";
import { mergeHourHistograms } from "./calibration-helpers";
import {
  DAY_MS,
  HOUR_MS,
  appBuild,
  histogramBinning,
  loadRecipeInput,
  readHourEntries,
  viewOptions,
  type StreamOption,
  type ViewOption,
} from "./data";
import { SvgChart } from "./SvgChart";

const RANGE_DAYS = [1, 7, 30] as const;

function RangePicker({
  days,
  onChange,
}: {
  days: number;
  onChange: (d: number) => void;
}): ReactNode {
  return (
    <div role="group" aria-label={t("science.range")} className="flex gap-2">
      {RANGE_DAYS.map((d) => (
        <button
          key={d}
          aria-pressed={days === d}
          className={`rounded-md border px-3 py-1 text-sm ${days === d ? "border-accent text-accent" : "border-border"}`}
          onClick={() => onChange(d)}
        >
          {t("science.range.days", { days: d })}
        </button>
      ))}
    </div>
  );
}

export interface RecipeDraft {
  name: string;
  deadTime: boolean;
  pressure: "off" | "calibration" | "fixed";
  beta: number;
  p0: number;
  calibration: boolean;
  threshold: "off" | "value" | "calibration";
  thresholdValue: number;
  binMinutes: number;
}

export function draftToSteps(d: RecipeDraft, unit?: "mV" | "adc"): v2.RecipeStep[] {
  const steps: v2.RecipeStep[] = [];
  if (d.calibration) steps.push({ kind: "calibration", mode: "valid-at-time" });
  if (d.threshold !== "off") {
    steps.push(
      d.threshold === "value"
        ? {
            kind: "amplitudeThreshold",
            source: "value",
            value: d.thresholdValue,
            ...(unit === undefined ? {} : { unit }),
          }
        : { kind: "amplitudeThreshold", source: "calibration" },
    );
  }
  steps.push({ kind: "deadTime", enabled: d.deadTime });
  if (d.pressure !== "off") {
    steps.push(
      d.pressure === "fixed"
        ? {
            kind: "pressure",
            enabled: true,
            source: "fixed",
            betaPercentPerHpa: d.beta,
            p0Hpa: d.p0,
          }
        : { kind: "pressure", enabled: true, source: "calibration" },
    );
  }
  steps.push({ kind: "bin", minutes: d.binMinutes });
  return steps;
}

function ViewsPanel({ stream, canWrite }: { stream: StreamOption; canWrite: boolean }): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [days, setDays] = useState(1);
  const [left, setLeft] = useState("raw");
  const [right, setRight] = useState("raw");
  const [draft, setDraft] = useState<RecipeDraft | null>(null);
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const chart = useRef<SVGSVGElement | null>(null);
  const res = useResource(
    provider === null ? null : `views:${stream.streamId}:${days}`,
    async () => {
      if (provider === null) throw new Error("no provider");
      const toTs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const fromTs = toTs - days * DAY_MS;
      const [views, recipes, input] = await Promise.all([
        provider.listViews(stream.streamId),
        provider.listRecipes(stream.stationId),
        loadRecipeInput(provider, stream, fromTs, toTs, true),
      ]);
      return { views: viewOptions(views.items), recipes: recipes.items, input };
    },
  );
  if (res.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (res.status === "error") {
    return <p className="text-secondary">{t("science.views.unavailable", { error: res.error })}</p>;
  }
  const { views, recipes, input } = res.data;
  const pick = (id: string): ViewOption =>
    views.find((v) => v.id === id) ?? (views[0] as ViewOption);
  const results: [ViewOption, RecipeResult][] = [left, right].map((id) => {
    const v = pick(id);
    return [v, applyRecipe(input, v.steps)];
  });
  const control = "rounded-md border border-border bg-surface px-2 py-1";

  async function saveRecipe(d: RecipeDraft): Promise<void> {
    if (provider === null || user === null) return;
    setMsg(null);
    try {
      const steps = draftToSteps(d, input.histogramUnit);
      const id =
        d.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "recipe";
      const version =
        recipes.filter((r) => r.id === id).reduce((m, r) => Math.max(m, r.version), 0) + 1;
      const now = Date.now();
      await provider.addRecipe({
        schemaVersion: 2,
        id,
        version,
        stationId: stream.stationId,
        name: d.name,
        steps,
        authorUid: user.uid,
        createdAt: now,
      });
      const viewVersion =
        (await provider.listViews(stream.streamId)).items
          .filter((v) => v.id === id)
          .reduce((m, v) => Math.max(m, v.version), 0) + 1;
      await provider.addView({
        schemaVersion: 2,
        id,
        version: viewVersion,
        streamId: stream.streamId,
        name: d.name,
        recipe: { id, version },
        steps,
        authorUid: user.uid,
        createdAt: now,
      });
      setDraft(null);
      setRight(id);
      res.reload();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }

  async function materialize(v: ViewOption, r: RecipeResult): Promise<void> {
    if (provider === null || user === null) return;
    setMsg(null);
    try {
      const build = appBuild();
      await provider.materializeView({
        schemaVersion: 2,
        id: dp.randomId(),
        streamId: stream.streamId,
        derived: true,
        label: label.trim(),
        requestedBy: user.uid,
        producedBy: "web",
        source: {
          viewId: v.id,
          ...(v.version === undefined ? {} : { viewVersion: v.version }),
          steps: [...v.steps],
          fromTs: input.fromTs,
          toTs: input.toTs,
          physicsVersion: PHYSICS_VERSION,
          ...(build === undefined ? {} : { build }),
        },
        quantity: r.quantity,
        unit: r.unit,
        binMs: r.binMs,
        ts: r.points.map((p) => p.start),
        value: r.points.map((p) => p.value),
        sigma: r.points.map((p) => p.sigma),
        uncorrected: r.points.map((p) => p.uncorrected),
        applied: [...r.applied],
        notApplied: [...r.notApplied],
        excludedCells: r.excludedCells,
        ...(r.effectiveThreshold === undefined ? {} : { effectiveThreshold: r.effectiveThreshold }),
        createdAt: Date.now(),
      });
      setLabel("");
      setMsg(t("science.views.materialized"));
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }

  const build = appBuild();
  const card = makeCard({
    kind: "views",
    inputs: results.map(([v]) => ({
      streamId: stream.streamId,
      viewId: v.id,
      ...(v.version === undefined ? {} : { viewVersion: v.version }),
      label: v.name,
      fromTs: input.fromTs,
      toTs: input.toTs,
    })),
    parameters: { steps: results.map(([v]) => v.steps) },
    provenances: results.map(([, r]) => r.provenance),
    createdAt: Date.now(),
    ...(build === undefined ? {} : { build }),
  });
  const starts = [...new Set(results.flatMap(([, r]) => r.points.map((p) => p.start)))].sort(
    (a, b) => a - b,
  );

  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{t("science.views.title")}</h2>
        <RangePicker days={days} onChange={setDays} />
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm">
          {t("science.views.left")}
          <select className={control} value={left} onChange={(e) => setLeft(e.target.value)}>
            {views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          {t("science.views.right")}
          <select className={control} value={right} onChange={(e) => setRight(e.target.value)}>
            {views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SvgChart
        ref={chart}
        title={t("science.views.chart")}
        xLabel={t("science.axis.timeUtc")}
        yLabel="s⁻¹"
        timeX
        series={results.map(([v, r], i) => ({
          label: `${i === 0 ? "A" : "B"}: ${v.name}`,
          kind: "line" as const,
          gapX: r.binMs * 1.5,
          points: r.points.map((p) => ({ x: p.start, y: p.value, err: p.sigma })),
        }))}
      />
      <div className="grid gap-2 text-sm md:grid-cols-2">
        {results.map(([v, r], i) => (
          <div key={`${v.id}-${i}`} className="rounded border border-border p-2">
            <p className="font-medium">{v.name}</p>
            <p className="text-secondary">
              {t("science.views.summary", {
                points: r.points.length,
                quantity: r.quantity,
                cells: r.cellKind,
              })}
            </p>
            {r.applied.length > 0 && (
              <p>{t("science.views.applied", { steps: r.applied.join(", ") })}</p>
            )}
            {r.notApplied.map((n) => (
              <p key={n.step} className="text-[var(--color-warning)]">
                {t("science.views.notApplied", { step: n.step, reason: n.reason })}
              </p>
            ))}
            {r.excludedCells > 0 && (
              <p>{t("science.views.excluded", { count: r.excludedCells })}</p>
            )}
            {r.effectiveThreshold !== undefined && (
              <p>{t("science.views.threshold", { value: r.effectiveThreshold })}</p>
            )}
          </div>
        ))}
      </div>
      {canWrite && (
        <div className="space-y-3">
          {draft === null ? (
            <button
              className="rounded-md border border-border px-3 py-1.5"
              onClick={() =>
                setDraft({
                  name: "",
                  deadTime: true,
                  pressure: "off",
                  beta: -0.12,
                  p0: 768,
                  calibration: true,
                  threshold: "off",
                  thresholdValue: 0,
                  binMinutes: 60,
                })
              }
            >
              {t("science.views.new")}
            </button>
          ) : (
            <RecipeForm
              draft={draft}
              onChange={setDraft}
              onCancel={() => setDraft(null)}
              onSave={(d) => void saveRecipe(d)}
            />
          )}
          {right !== "raw" && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-sm">
                {t("science.views.materializeLabel")}
                <input
                  className={`${control} w-72`}
                  value={label}
                  maxLength={120}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              <button
                className="rounded-md border border-border px-3 py-1.5"
                disabled={label.trim() === ""}
                onClick={() => {
                  const r = results[1];
                  if (r !== undefined) void materialize(r[0], r[1]);
                }}
              >
                {t("science.views.materialize")}
              </button>
              <p className="w-full text-sm text-secondary">{t("science.views.materializeNote")}</p>
            </div>
          )}
        </div>
      )}
      {msg !== null && <p role="status">{msg}</p>}
      <CardPanel
        card={card}
        name={`muonhub-views-${stream.streamId}`}
        header={[
          "bin_start_utc",
          ...results.flatMap(([v], i) => {
            const tag = `${i === 0 ? "A" : "B"} ${v.name}`;
            return [`${tag} rate_per_s`, `${tag} sigma`, `${tag} counts`];
          }),
        ]}
        rows={starts.map((s) => [
          new Date(s).toISOString(),
          ...results.flatMap(([, r]) => {
            const p = r.points.find((q) => q.start === s);
            return [p?.value, p?.sigma, p?.counts];
          }),
        ])}
        data={results.map(([v, r]) => ({ view: v, result: r }))}
        chart={chart}
      />
    </section>
  );
}

function RecipeForm(props: {
  draft: RecipeDraft;
  onChange: (d: RecipeDraft) => void;
  onCancel: () => void;
  onSave: (d: RecipeDraft) => void;
}): ReactNode {
  const d = props.draft;
  const set = (patch: Partial<RecipeDraft>): void => props.onChange({ ...d, ...patch });
  const control = "rounded-md border border-border bg-surface px-2 py-1";
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-3 text-sm">
      <legend className="px-1">{t("science.recipe.title")}</legend>
      <label className="flex items-center gap-2">
        {t("science.recipe.name")}
        <input
          className={control}
          value={d.name}
          maxLength={120}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={d.calibration}
          onChange={(e) => set({ calibration: e.target.checked })}
        />
        {t("science.recipe.calibration")}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={d.deadTime}
          onChange={(e) => set({ deadTime: e.target.checked })}
        />
        {t("science.recipe.deadTime")}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          {t("science.recipe.pressure")}
          <select
            className={control}
            value={d.pressure}
            onChange={(e) => set({ pressure: e.target.value as RecipeDraft["pressure"] })}
          >
            <option value="off">{t("science.recipe.off")}</option>
            <option value="calibration">{t("science.recipe.fromCalibration")}</option>
            <option value="fixed">{t("science.recipe.fixed")}</option>
          </select>
        </label>
        {d.pressure === "fixed" && (
          <>
            <label className="flex items-center gap-1">
              {t("science.recipe.beta")}
              <input
                className={`${control} w-20`}
                type="number"
                step="0.01"
                value={d.beta}
                onChange={(e) => set({ beta: Number(e.target.value) })}
              />
            </label>
            <label className="flex items-center gap-1">
              {t("science.recipe.p0")}
              <input
                className={`${control} w-20`}
                type="number"
                value={d.p0}
                onChange={(e) => set({ p0: Number(e.target.value) })}
              />
            </label>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          {t("science.recipe.threshold")}
          <select
            className={control}
            value={d.threshold}
            onChange={(e) => set({ threshold: e.target.value as RecipeDraft["threshold"] })}
          >
            <option value="off">{t("science.recipe.off")}</option>
            <option value="value">{t("science.recipe.fixed")}</option>
            <option value="calibration">{t("science.recipe.fromCalibration")}</option>
          </select>
        </label>
        {d.threshold === "value" && (
          <input
            className={`${control} w-20`}
            type="number"
            aria-label={t("science.recipe.threshold")}
            value={d.thresholdValue}
            onChange={(e) => set({ thresholdValue: Number(e.target.value) })}
          />
        )}
      </div>
      <p className="text-secondary">{t("science.recipe.thresholdNote")}</p>
      <label className="flex items-center gap-2">
        {t("science.bin")}
        <select
          className={control}
          value={d.binMinutes}
          onChange={(e) => set({ binMinutes: Number(e.target.value) })}
        >
          {[1, 10, 60, 1440].map((m) => (
            <option key={m} value={m}>
              {t("science.bin.minutes", { minutes: m })}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        <button
          className="rounded-md border border-accent px-3 py-1 text-accent"
          disabled={d.name.trim() === ""}
          onClick={() => props.onSave(d)}
        >
          {t("science.recipe.save")}
        </button>
        <button className="rounded-md border border-border px-3 py-1" onClick={props.onCancel}>
          {t("station.cancel")}
        </button>
      </div>
    </fieldset>
  );
}

function SpectrumPanel({ stream }: { stream: StreamOption }): ReactNode {
  const provider = useDataProvider();
  const [days, setDays] = useState(1);
  const chart = useRef<SVGSVGElement | null>(null);
  const res = useResource(
    provider === null ? null : `spectrum:${stream.streamId}:${days}`,
    async () => {
      if (provider === null) throw new Error("no provider");
      const toTs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const fromTs = toTs - days * DAY_MS;
      const [hours, binning] = await Promise.all([
        readHourEntries(provider, stream.streamId, fromTs, toTs),
        histogramBinning(provider, stream.device),
      ]);
      return { hours, binning, fromTs, toTs };
    },
  );
  if (res.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (res.status === "error") {
    return (
      <p className="text-secondary">{t("science.spectrum.unavailable", { error: res.error })}</p>
    );
  }
  const { hours, binning, fromTs, toTs } = res.data;
  const unit = binning?.unit ?? "mV";
  const h = binning === undefined ? undefined : mergeHourHistograms(hours, binning.edges, unit);
  const fit = h === undefined || h.status !== "ok" ? undefined : fitMpv(h);
  const centers =
    h === undefined
      ? []
      : h.counts.map((c, i) => ({
          x: ((h.edges[i] as number) + (h.edges[i + 1] as number)) / 2,
          y: c,
        }));
  const peak = centers.reduce((m, p) => Math.max(m, p.y), 0);
  const fitCurve =
    fit?.status === "ok" && fit.mpv !== undefined && fit.width !== undefined
      ? centers.map((p) => ({
          x: p.x,
          y:
            (peak * moyalPdf(p.x, fit.mpv as number, fit.width as number)) /
            moyalPdf(fit.mpv as number, fit.mpv as number, fit.width as number),
        }))
      : [];
  const build = appBuild();
  return (
    <section className="space-y-3 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{t("science.spectrum.title")}</h2>
        <RangePicker days={days} onChange={setDays} />
      </div>
      {h === undefined || h.status !== "ok" ? (
        <p className="text-secondary">{t("science.spectrum.none")}</p>
      ) : (
        <>
          <SvgChart
            ref={chart}
            title={t("science.spectrum.title")}
            xLabel={t("science.spectrum.axis", { unit })}
            yLabel={t("science.spectrum.counts")}
            logY
            series={[
              {
                label: t("science.spectrum.events"),
                kind: "bars",
                points: centers.filter((p) => p.y > 0),
              },
              ...(fitCurve.length > 0
                ? [
                    {
                      label: t("science.spectrum.fit"),
                      kind: "line" as const,
                      points: fitCurve.filter((p) => p.y >= 0.5),
                    },
                  ]
                : []),
            ]}
          />
          <p className="font-mono text-sm">
            {fit?.status === "ok"
              ? t("science.spectrum.mpv", {
                  mpv: (fit.mpv as number).toFixed(1),
                  sigma: (fit.sigmaMpv ?? 0).toFixed(1),
                  unit,
                })
              : t("science.spectrum.noFit")}
            {t("ui.separator")}
            {t("science.spectrum.saturated", { count: h.saturated })}
          </p>
          <CardPanel
            card={makeCard({
              kind: "spectrum",
              inputs: [{ streamId: stream.streamId, viewId: "raw", fromTs, toTs }],
              parameters: { hours: hours.length, bins: h.counts.length, unit },
              provenances: [h.provenance, ...(fit === undefined ? [] : [fit.provenance])],
              createdAt: Date.now(),
              ...(build === undefined ? {} : { build }),
            })}
            name={`muonhub-spectrum-${stream.streamId}`}
            header={["bin_low", "bin_high", "counts"]}
            rows={h.counts.map((c, i) => [h.edges[i], h.edges[i + 1], c])}
            data={{ histogram: h, fit }}
            chart={chart}
          />
        </>
      )}
    </section>
  );
}

function QualityPanel({ stream }: { stream: StreamOption }): ReactNode {
  const provider = useDataProvider();
  const [days, setDays] = useState(1);
  const res = useResource(
    provider === null ? null : `quality:${stream.streamId}:${days}`,
    async () => {
      if (provider === null) throw new Error("no provider");
      const toTs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const fromTs = toTs - days * DAY_MS;
      return loadRecipeInput(provider, stream, fromTs, toTs, false);
    },
  );
  if (res.status === "loading") return null;
  if (res.status === "error") return <p className="text-secondary">{res.error}</p>;
  const input = res.data;
  const q = qualityStats(input.minutes, input.fromTs, input.toTs);
  const bins = binSeries(input.minutes, {
    fromTs: input.fromTs,
    toTs: input.toTs,
    binMs: HOUR_MS,
  }).filter((b): b is NonNullable<typeof b> => b !== undefined);
  const z = binZScores(bins);
  const rolling = rollingStats(bins, HOUR_MS, 6);
  return (
    <section className="space-y-3 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">{t("science.quality.title")}</h2>
        <RangePicker days={days} onChange={setDays} />
      </div>
      <dl className="grid gap-2 text-sm md:grid-cols-4">
        <div>
          <dt className="text-secondary">{t("science.quality.coverage")}</dt>
          <dd className="font-mono">
            {t("science.percent", { value: (100 * q.coverage).toFixed(1) })}
          </dd>
        </div>
        <div>
          <dt className="text-secondary">{t("science.quality.deadTime")}</dt>
          <dd className="font-mono">
            {q.deadTimePercent === undefined
              ? t("science.quality.notMeasured")
              : `${q.deadTimePercent.toFixed(3)} %`}
          </dd>
        </div>
        <div>
          <dt className="text-secondary">{t("science.quality.meanRate")}</dt>
          <dd className="font-mono">
            {z.meanRate === undefined ? "—" : `${z.meanRate.toFixed(3)} s⁻¹`}
          </dd>
        </div>
        <div>
          <dt className="text-secondary">{t("science.quality.maxZ")}</dt>
          <dd className="font-mono">
            {z.maxAbs === undefined
              ? "—"
              : `${z.maxAbs.z.toFixed(2)} (${new Date(z.maxAbs.start).toISOString().slice(0, 16)})`}
          </dd>
        </div>
      </dl>
      <SvgChart
        title={t("science.quality.chart")}
        xLabel={t("science.axis.timeUtc")}
        yLabel="z"
        timeX
        height={200}
        series={[
          {
            label: t("science.quality.z"),
            kind: "points",
            points: z.points.map((p) => ({ x: p.start, y: p.z })),
          },
        ]}
        hLines={[
          { y: 3, label: "+3σ" },
          { y: -3, label: "−3σ" },
        ]}
      />
      <SvgChart
        title={t("science.quality.rolling")}
        xLabel={t("science.axis.timeUtc")}
        yLabel="s⁻¹"
        timeX
        height={200}
        series={[
          {
            label: t("science.quality.rollingMean"),
            kind: "line",
            gapX: 1.5 * HOUR_MS,
            points: rolling.flatMap((r) =>
              r.mean === undefined ? [] : [{ x: r.start, y: r.mean, err: r.sd ?? 0 }],
            ),
          },
        ]}
      />
      <p className="text-sm text-secondary">{t("science.quality.note")}</p>
    </section>
  );
}

/** All science panels of one stream. */
export function StreamScience(props: { stream: StreamOption; canWrite: boolean }): ReactNode {
  return (
    <div className="space-y-6">
      <ViewsPanel stream={props.stream} canWrite={props.canWrite} />
      <SpectrumPanel stream={props.stream} />
      <QualityPanel stream={props.stream} />
    </div>
  );
}

/** Science panels for the stream dashboard; resolves whether the user may write views. */
export function StreamScienceSection(props: {
  streamId: string;
  station: v2.Station;
  device: v2.Device | null;
}): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const role = useResource(
    provider === null || user === null ? null : `role:${props.station.id}:${user.uid}`,
    async () => {
      if (provider === null || user === null) throw new Error("no provider");
      return resolveStationRole(provider, props.station, user.uid);
    },
  );
  const stream: StreamOption = {
    streamId: props.streamId,
    label: props.device?.label ?? props.streamId,
    stationId: props.station.id,
    stationName: props.station.name,
    device: props.device,
  };
  return (
    <StreamScience
      stream={stream}
      canWrite={role.status === "ready" && canManageDevicesAndStreams(role.data)}
    />
  );
}

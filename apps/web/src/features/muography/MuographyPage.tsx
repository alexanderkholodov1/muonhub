"use client";

/**
 * Muography page (spec 0096 FR19): from the virtual muograph or a stream's uploaded hours, the hits
 * per plane, track side views (simulation), open sky against the acceptance-folded model, and
 * transmission and opacity per direction with their intervals; plus the feasibility and exposure
 * calculator. Computations are in `compute.ts`; nothing is written.
 */
import React, { useState, type ReactNode } from "react";
import { Stat } from "@muonhub/ui";
import {
  combineHours,
  plannedMuograph,
  sharedHours,
  type OpacityResult,
  type TelescopeGeometry,
} from "@muonhub/muography";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t } from "@/i18n/t";
import { listReadableStreams, type StreamOption } from "@muonhub/app-core/science/data";
import {
  analyse,
  feasibilityFor,
  gridShape,
  simulateExposure,
  type Analysis,
  type Exposure,
  type SideTrack,
} from "@muonhub/app-core/muography/compute";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const fmt = (v: number, digits = 2): string =>
  Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(digits + 1);

/** Local calendar day `YYYY-MM-DD`. */
const dayInput = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dayStart = (value: string): number | null => {
  const [y, m, d] = value.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  const ms = new Date(y, m - 1, d).getTime();
  return Number.isNaN(ms) ? null : ms;
};

/** A direction-bin grid: one cell per (Δi, Δj), shaded by value; empty cells are outlined only. */
export function BinGrid(props: {
  geometry: TelescopeGeometry;
  values: readonly (number | null)[];
  format: (v: number, index: number) => string;
  label: string;
  /** What an empty cell says; default "no data". */
  empty?: (index: number) => string;
}): ReactNode {
  const { rows, cols } = gridShape(props.geometry);
  const size = 36;
  const finite = props.values.filter((v): v is number => v !== null && Number.isFinite(v));
  const max = Math.max(...finite, 1e-12);
  return (
    <figure>
      <svg
        viewBox={`0 0 ${cols * size} ${rows * size}`}
        role="img"
        aria-label={props.label}
        className="w-full max-w-xs"
      >
        {props.values.map((v, k) => {
          const r = Math.floor(k / cols);
          const c = k % cols;
          const di = r - (props.geometry.nx - 1);
          const dj = c - (props.geometry.ny - 1);
          const ok = v !== null && Number.isFinite(v);
          return (
            <rect
              key={k}
              x={c * size + 1}
              y={r * size + 1}
              width={size - 2}
              height={size - 2}
              fill={ok ? "var(--color-accent, #f80)" : "none"}
              fillOpacity={ok ? Math.max(0.05, (v as number) / max) : 0}
              stroke="var(--color-border, #555)"
            >
              <title>
                {t("muography.grid.cell", {
                  di,
                  dj,
                  value: ok
                    ? props.format(v as number, k)
                    : (props.empty?.(k) ?? t("muography.grid.empty")),
                })}
              </title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="mt-1 text-sm text-secondary">{t("muography.grid.axes")}</figcaption>
    </figure>
  );
}

function HitMap(props: { exposure: Exposure; geometry: TelescopeGeometry }): ReactNode {
  const { planeHits, stripHits } = props.exposure;
  const max = Math.max(...(stripHits ?? [planeHits]).flat(), 1);
  return (
    <section aria-labelledby="hits-heading" className="space-y-3">
      <h2 id="hits-heading" className="text-xl font-semibold">
        {t("muography.hits")}
      </h2>
      <p className="text-secondary">{t("muography.hits.note")}</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {planeHits.map((n, p) => (
          <li key={p}>
            <span>
              {t("muography.hits.plane", {
                station: Math.floor(p / 2),
                axis: p % 2 === 0 ? "X" : "Y",
              })}
            </span>{" "}
            <span className="text-secondary">{t("muography.hits.total", { count: n })}</span>
            {stripHits?.[p] !== undefined && (
              <svg
                viewBox={`0 0 ${stripHits[p].length * 20} 40`}
                role="img"
                aria-label={t("muography.hits.plane", {
                  station: Math.floor(p / 2),
                  axis: p % 2 === 0 ? "X" : "Y",
                })}
                className="mt-1 h-10 w-40"
              >
                {stripHits[p].map((h, s) => (
                  <rect
                    key={s}
                    x={s * 20 + 2}
                    width={16}
                    y={40 - (h / max) * 38}
                    height={(h / max) * 38}
                    fill="var(--color-secondary, #888)"
                  />
                ))}
              </svg>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SideViews(props: {
  tracks: readonly SideTrack[];
  geometry: TelescopeGeometry;
}): ReactNode {
  const g = props.geometry;
  const z = g.stationZCm;
  const half = (Math.max(g.nx, g.ny) * g.pitchCm) / 2;
  const top = z[z.length - 1]!;
  const view = (pick: (tr: SideTrack) => readonly number[], label: string): ReactNode => (
    <figure>
      <svg
        viewBox={`${-half - 5} -5 ${2 * half + 10} ${top + 10}`}
        role="img"
        aria-label={label}
        className="h-56 w-full max-w-xs"
      >
        {z.map((zz, s) => (
          <line
            key={s}
            x1={-half}
            x2={half}
            y1={top - zz}
            y2={top - zz}
            stroke="var(--color-border, #555)"
            strokeWidth={1.5}
          />
        ))}
        {props.tracks.map((tr, k) => {
          const xs = pick(tr);
          return (
            <polyline
              key={k}
              points={xs.map((x, s) => `${x},${top - z[s]!}`).join(" ")}
              fill="none"
              stroke="var(--color-accent, #f80)"
              strokeOpacity={0.6}
              strokeWidth={0.8}
            />
          );
        })}
      </svg>
      <figcaption className="text-sm text-secondary">{label}</figcaption>
    </figure>
  );
  return (
    <section aria-labelledby="side-heading" className="space-y-3">
      <h2 id="side-heading" className="text-xl font-semibold">
        {t("muography.side")}
      </h2>
      <p className="text-secondary">{t("muography.side.note")}</p>
      <div className="flex flex-wrap gap-6">
        {view((tr) => tr.x, t("muography.side.xz"))}
        {view((tr) => tr.y, t("muography.side.yz"))}
      </div>
    </section>
  );
}

const limit = (v: number | null): string => (v === null ? "—" : fmt(v));

/** What the data say of an opacity that has no value. */
function opacityText(o: OpacityResult | null): string {
  if (o?.kind === "lower-limit" && o.lower !== null)
    return t("muography.opacity.atLeast", { value: fmt(o.lower) });
  if (o?.kind === "upper-limit" && o.upper !== null)
    return t("muography.opacity.atMost", { value: fmt(o.upper) });
  if (o?.kind === "inconsistent") return t("muography.opacity.inconsistent");
  return t("muography.grid.empty");
}

const accidentals = (e: Exposure): string => {
  const tracks = sum(e.counts);
  return e.accidentalTracks === null || tracks === 0
    ? "—"
    : `${((100 * e.accidentalTracks) / tracks).toFixed(1)} %`;
};

function Results(props: { analysis: Analysis; sky: Exposure; target: Exposure | null }): ReactNode {
  const { analysis: a, sky, target } = props;
  const g = a.geometry;
  const perHour = (v: number): string => t("muography.unit.perHour", { value: fmt(v * 3600) });
  return (
    <>
      <section aria-labelledby="exposure-heading" className="space-y-2">
        <h2 id="exposure-heading" className="text-xl font-semibold">
          {t("muography.exposure")}
        </h2>
        <p>
          {t("muography.exposure.sky", { hours: fmt(sky.liveS / 3600), tracks: sum(sky.counts) })}
        </p>
        {target !== null && (
          <p>
            {t("muography.exposure.target", {
              hours: fmt(target.liveS / 3600),
              tracks: sum(target.counts),
            })}
          </p>
        )}
        {[sky, ...(target === null ? [] : [target])].some((e) => e.accidentalTracks !== null) && (
          <p>
            {t("muography.exposure.accidentals", {
              sky: accidentals(sky),
              target: target === null ? "—" : accidentals(target),
            })}
          </p>
        )}
      </section>

      <section aria-labelledby="sky-heading" className="space-y-3">
        <h2 id="sky-heading" className="text-xl font-semibold">
          {t("muography.openSky")}
        </h2>
        <p className="text-secondary">{t("muography.openSky.note")}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat
            label={t("muography.openSky.normalization")}
            value={`${a.openSky.normalization.toFixed(3)} ± ${a.openSky.normalizationError.toFixed(3)}`}
          />
          <Stat label={t("muography.openSky.p")} value={a.openSky.pValue?.toPrecision(2) ?? "—"} />
          <Stat label={t("muography.openSky.total")} value={perHour(a.expectedTotalPerS)} />
        </div>
        <div className="flex flex-wrap gap-8">
          <BinGrid
            geometry={g}
            values={a.bins.map((b) => b.observedRatePerS)}
            format={perHour}
            label={t("muography.openSky.observed")}
          />
          <BinGrid
            geometry={g}
            values={a.bins.map((b) => b.expectedRatePerS * a.openSky.normalization)}
            format={perHour}
            label={t("muography.openSky.expected")}
          />
        </div>
      </section>

      <section aria-labelledby="transmission-heading" className="space-y-3">
        <h2 id="transmission-heading" className="text-xl font-semibold">
          {t("muography.transmission")}
        </h2>
        {target === null ? (
          <p>{t("muography.transmission.none")}</p>
        ) : (
          <>
            <p className="text-secondary">{t("muography.transmission.note")}</p>
            <div className="flex flex-wrap gap-8">
              <BinGrid
                geometry={g}
                values={a.bins.map((b) => b.transmission?.value ?? null)}
                format={(v, k) => {
                  const tr = a.bins[k]?.transmission;
                  return tr === undefined || tr === null
                    ? fmt(v)
                    : `${fmt(v)} [${fmt(tr.interval.lower)}, ${fmt(tr.interval.upper)}]`;
                }}
                label={t("muography.transmission")}
              />
              <div>
                <h3 className="mb-1 font-semibold">{t("muography.opacity")}</h3>
                <p className="mb-2 max-w-sm text-sm text-secondary">
                  {t("muography.opacity.note")}
                </p>
                <BinGrid
                  geometry={g}
                  values={a.bins.map((b) => b.opacity?.value ?? null)}
                  format={(v, k) => {
                    const op = a.bins[k]?.opacity;
                    return op === undefined || op === null
                      ? fmt(v)
                      : `${fmt(v)} [${limit(op.lower)}, ${limit(op.upper)}]`;
                  }}
                  empty={(k) => opacityText(a.bins[k]?.opacity ?? null)}
                  label={t("muography.opacity")}
                />
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function Feasibility(): ReactNode {
  const [opacity, setOpacity] = useState(600);
  const [precision, setPrecision] = useState(10);
  const [report, setReport] = useState<ReturnType<typeof feasibilityFor> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const geometry = plannedMuograph();
  const hours = (s: number): string =>
    Number.isFinite(s) ? t("muography.unit.hours", { value: fmt(s / 3600) }) : "∞";
  return (
    <section aria-labelledby="feas-heading" className="space-y-3">
      <h2 id="feas-heading" className="text-xl font-semibold">
        {t("muography.feasibility")}
      </h2>
      <p className="text-secondary">{t("muography.feasibility.note")}</p>
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex flex-col gap-1">
          {t("muography.feasibility.opacity")}
          <input
            type="number"
            min={0}
            step={50}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="w-32 rounded-md border border-border bg-surface px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("muography.feasibility.precision")}
          <input
            type="number"
            min={1}
            max={100}
            value={precision}
            onChange={(e) => setPrecision(Number(e.target.value))}
            className="w-24 rounded-md border border-border bg-surface px-2 py-1"
          />
        </label>
        <button
          className="rounded-md border border-accent px-3 py-1.5 text-accent"
          onClick={() => {
            try {
              setError(null);
              setReport(feasibilityFor(geometry, Math.max(0, opacity), precision / 100));
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          {t("muography.feasibility.compute")}
        </button>
      </div>
      {error !== null && <p role="alert">{error}</p>}
      {report !== null && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat
              label={t("muography.feasibility.skyRate")}
              value={t("muography.unit.perHour", {
                value: fmt(report.totalOpenSkyRatePerS * 3600),
              })}
            />
            <Stat
              label={t("muography.feasibility.targetRate")}
              value={t("muography.unit.perHour", { value: fmt(report.totalTargetRatePerS * 3600) })}
            />
            <Stat label={t("muography.feasibility.median")} value={hours(report.medianExposureS)} />
            <Stat
              label={t("muography.feasibility.best")}
              value={hours(report.bins[report.bestBins[0] ?? -1]?.exposureS ?? Infinity)}
            />
            <Stat
              label={t("muography.feasibility.accidentals")}
              value={t("muography.unit.perHour", { value: fmt(report.accidentalRatePerS * 3600) })}
            />
          </div>
          <BinGrid
            geometry={geometry}
            values={report.bins.map((b) =>
              Number.isFinite(b.exposureS) ? b.exposureS / 3600 : null,
            )}
            format={(v) => t("muography.unit.hours", { value: fmt(v) })}
            label={t("muography.feasibility.exposure")}
          />
        </>
      )}
    </section>
  );
}

interface Shown {
  readonly analysis: Analysis;
  readonly sky: Exposure;
  readonly target: Exposure | null;
  readonly tracks: readonly SideTrack[] | null;
  readonly synthetic: boolean;
  readonly skipped: number;
}

export function MuographyPage(): ReactNode {
  const provider = useDataProvider();
  const streams = useResource<StreamOption[]>(
    provider === null ? null : "muography-streams",
    async () => {
      if (provider === null) throw new Error("no provider");
      return listReadableStreams(provider);
    },
  );
  const [source, setSource] = useState<"sim" | "stream">("sim");
  const [skyHours, setSkyHours] = useState(1);
  const [targetHours, setTargetHours] = useState(1);
  const [opacity, setOpacity] = useState(600);
  const [seed, setSeed] = useState(1);
  const [streamId, setStreamId] = useState("");
  const [skyFrom, setSkyFrom] = useState(() => dayInput(Date.now() - 14 * DAY_MS));
  const [skyTo, setSkyTo] = useState(() => dayInput(Date.now() - 8 * DAY_MS));
  const [targetFrom, setTargetFrom] = useState(() => dayInput(Date.now() - 7 * DAY_MS));
  const [targetTo, setTargetTo] = useState(() => dayInput(Date.now()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const muographs =
    streams.status === "ready"
      ? streams.data.filter((s) => s.device?.deviceType.id === "muograph-assumed")
      : [];

  function simulate(): void {
    setBusy(true);
    setError(null);
    // Yield first so the busy state is painted before the simulation blocks the thread.
    setTimeout(() => {
      try {
        const clamp = (h: number): number => Math.min(6, Math.max(0.25, h));
        const sky = simulateExposure({ seed, hours: clamp(skyHours), targetOpacity: null });
        const target = simulateExposure({
          seed: seed + 1,
          hours: clamp(targetHours),
          targetOpacity: Math.max(0, opacity),
        });
        const geometry = plannedMuograph();
        setShown({
          analysis: analyse(geometry, sky.exposure, target.exposure),
          sky: sky.exposure,
          target: target.exposure,
          tracks: sky.tracks,
          synthetic: true,
          skipped: 0,
        });
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    }, 0);
  }

  async function hoursIn(from: string, to: string): Promise<v2.MuographyHour[]> {
    const a = dayStart(from);
    const b = dayStart(to);
    if (provider === null || a === null || b === null || b < a) return [];
    const fromHour = Math.floor(a / HOUR_MS) * HOUR_MS;
    const toHour = Math.floor((b + DAY_MS) / HOUR_MS) * HOUR_MS;
    const out: v2.MuographyHour[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: v2.MuographyHour[]; nextCursor: string | null } =
        await provider.listMuographyHours(streamId, fromHour, toHour, { limit: 200, cursor });
      out.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return out;
  }

  async function loadStream(): Promise<void> {
    if (streamId === "") return;
    setBusy(true);
    setError(null);
    setShown(null);
    try {
      const [skyHoursList, targetHoursList] = await Promise.all([
        hoursIn(skyFrom, skyTo),
        hoursIn(targetFrom, targetTo),
      ]);
      const shared = sharedHours(skyHoursList, targetHoursList);
      if (shared > 0) {
        setError(t("muography.stream.overlap", { count: shared }));
        return;
      }
      // The telescope with the longest open sky, and the target hours it measured.
      const sky = combineHours(skyHoursList).groups[0];
      if (sky === undefined) {
        setError(t("muography.stream.noHours"));
        return;
      }
      const target = combineHours(targetHoursList).groups.find((g) => g.key === sky.key) ?? null;
      setShown({
        analysis: analyse(sky.geometry, sky, target),
        sky,
        target,
        tracks: null,
        synthetic: sky.synthetic,
        skipped: skyHoursList.length - sky.hours + targetHoursList.length - (target?.hours ?? 0),
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const numberInput = (
    label: string,
    value: number,
    set: (v: number) => void,
    attrs: { min: number; max?: number; step: number },
  ): ReactNode => (
    <label className="flex flex-col gap-1">
      {label}
      <input
        type="number"
        {...attrs}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        className="w-28 rounded-md border border-border bg-surface px-2 py-1"
      />
    </label>
  );
  const dateInput = (label: string, value: string, set: (v: string) => void): ReactNode => (
    <label className="flex flex-col gap-1">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => set(e.target.value)}
        className="rounded-md border border-border bg-surface px-2 py-1"
      />
    </label>
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t("muography.title")}</h1>
        <p className="text-secondary">{t("muography.lead")}</p>
        <p role="note" className="rounded-md border border-border bg-surface px-4 py-3">
          {t("muography.notice")}
        </p>
      </div>

      <fieldset className="space-y-4">
        <legend className="mb-2 font-semibold">{t("muography.source")}</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="source"
              checked={source === "sim"}
              onChange={() => setSource("sim")}
            />
            {t("muography.source.sim")}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="source"
              checked={source === "stream"}
              onChange={() => setSource("stream")}
            />
            {t("muography.source.stream")}
          </label>
        </div>

        {source === "sim" ? (
          <div className="flex flex-wrap items-end gap-6">
            {numberInput(t("muography.sim.skyHours"), skyHours, setSkyHours, {
              min: 0.25,
              max: 6,
              step: 0.25,
            })}
            {numberInput(t("muography.sim.targetHours"), targetHours, setTargetHours, {
              min: 0.25,
              max: 6,
              step: 0.25,
            })}
            {numberInput(t("muography.sim.opacity"), opacity, setOpacity, { min: 0, step: 50 })}
            {numberInput(t("muography.sim.seed"), seed, setSeed, { min: 1, step: 1 })}
            <button
              className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
              disabled={busy}
              onClick={simulate}
            >
              {t("muography.sim.run")}
            </button>
          </div>
        ) : streams.status === "loading" ? (
          <p role="status">{t("state.loading")}</p>
        ) : streams.status === "error" ? (
          <p role="alert">{streams.error}</p>
        ) : muographs.length === 0 ? (
          <p>{t("muography.stream.none")}</p>
        ) : (
          <div className="space-y-4">
            <label className="flex flex-col gap-1">
              {t("muography.source.stream")}
              <select
                value={streamId}
                onChange={(e) => setStreamId(e.target.value)}
                className="max-w-md rounded-md border border-border bg-surface px-2 py-1"
              >
                <option value="">{t("muography.stream.choose")}</option>
                {muographs.map((o) => (
                  <option key={o.streamId} value={o.streamId}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-end gap-6">
              <span className="font-semibold">{t("muography.stream.sky")}</span>
              {dateInput(t("muography.stream.from"), skyFrom, setSkyFrom)}
              {dateInput(t("muography.stream.to"), skyTo, setSkyTo)}
            </div>
            <div className="flex flex-wrap items-end gap-6">
              <span className="font-semibold">{t("muography.stream.target")}</span>
              {dateInput(t("muography.stream.from"), targetFrom, setTargetFrom)}
              {dateInput(t("muography.stream.to"), targetTo, setTargetTo)}
            </div>
            <button
              className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
              disabled={busy || streamId === ""}
              onClick={() => void loadStream()}
            >
              {t("muography.stream.load")}
            </button>
          </div>
        )}
      </fieldset>

      {busy && (
        <p role="status">{source === "sim" ? t("muography.sim.running") : t("state.loading")}</p>
      )}
      {error !== null && <p role="alert">{error}</p>}

      {shown !== null && (
        <>
          {shown.synthetic && <p className="text-secondary">{t("muography.sim.synthetic")}</p>}
          {shown.skipped > 0 && <p>{t("muography.stream.skipped", { count: shown.skipped })}</p>}
          <HitMap exposure={shown.sky} geometry={shown.analysis.geometry} />
          {shown.tracks !== null && shown.tracks.length > 0 && (
            <SideViews tracks={shown.tracks} geometry={shown.analysis.geometry} />
          )}
          <Results analysis={shown.analysis} sky={shown.sky} target={shown.target} />
        </>
      )}

      <Feasibility />
    </div>
  );
}

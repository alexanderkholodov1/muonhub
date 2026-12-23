"use client";

/**
 * The seismic channel beside the particle rate (spec 0097 FR13–FR15): aligned charts, the minutes
 * the seismic channel flags as suspect, and the pre-registered exploratory correlation. The protocol
 * is frozen (hashed) with its span and streams before anything is computed; the honesty notice is
 * always shown. Nothing here is, or is presented as, earthquake prediction.
 */
import React, { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { v2 } from "@muonhub/shared";
import {
  EXPLORATORY_TEMPLATE_V2,
  familySize,
  flagSystematics,
  freezePreRegistration,
  instantiateProtocol,
  relativeThresholds,
  runExploratoryCorrelation,
  templateHash,
  type CorrelationResult,
  type FrozenPreRegistration,
  type SystematicsReason,
} from "@muonhub/seismic";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t, type MessageKey } from "@/i18n/t";
import { TimeChart } from "@/features/dashboard/TimeChart";
import { listReadableStreams, readMinutes, type StreamOption } from "@/features/science/data";
import { MINUTE_MS, featureSeries, isSampledDeviceType } from "./series";
import { readAllPages } from "./useRange";

const DAY_MS = 86_400_000;
const RANGE_DAYS = [7, 14, 30] as const;
const REASONS: readonly SystematicsReason[] = [
  "vibration",
  "event",
  "tilt",
  "no-signal",
  "no-seismic-data",
  "warmup",
];

interface Loaded {
  readonly frozen: FrozenPreRegistration;
  readonly particle: v2.MinuteRecord[];
  readonly seismic: v2.SampledMinuteRecord[];
  readonly fromTs: number;
  readonly toTs: number;
  /** Clock source of every session in the data; "none" for a session that cannot be read. */
  readonly timeSources: string[];
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Counts of flagged minutes per reason. */
export function countFlags(
  particle: readonly v2.MinuteRecord[],
  seismic: readonly v2.SampledMinuteRecord[],
): Record<SystematicsReason, number> {
  const counts = Object.fromEntries(REASONS.map((r) => [r, 0])) as Record<
    SystematicsReason,
    number
  >;
  const flags = flagSystematics(
    particle.map((m) => m.ts),
    seismic,
    relativeThresholds(seismic),
  );
  for (const f of flags) for (const r of f.reasons) counts[r] += 1;
  return counts;
}

/** A plain-SVG histogram of the null distribution with the observed value marked. */
function NullHistogram(props: { values: readonly number[]; observed: number }): ReactNode {
  const W = 480;
  const H = 160;
  const bins = 24;
  const max = Math.max(props.observed, ...props.values, 1e-9) * 1.05;
  const counts = new Array<number>(bins).fill(0);
  for (const v of props.values) counts[Math.min(bins - 1, Math.floor((v / max) * bins))]! += 1;
  const top = Math.max(...counts, 1);
  const x = (props.observed / max) * W;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={t("seismic.result.null")}
      className="w-full max-w-xl"
    >
      {counts.map((c, i) => (
        <rect
          key={i}
          x={(i * W) / bins + 1}
          width={W / bins - 2}
          y={H - (c / top) * (H - 10)}
          height={(c / top) * (H - 10)}
          fill="var(--color-secondary, #888)"
        />
      ))}
      <line x1={x} x2={x} y1={0} y2={H} stroke="var(--color-accent, #f80)" strokeWidth={2} />
    </svg>
  );
}

export function SeismicComparison(): ReactNode {
  const provider = useDataProvider();
  const params = useSearchParams();
  const streams = useResource<StreamOption[]>(
    provider === null ? null : "seismic-streams",
    async () => {
      if (provider === null) throw new Error("no provider");
      return listReadableStreams(provider);
    },
  );
  const [particleId, setParticleId] = useState(params.get("particle") ?? "");
  const [seismicId, setSeismicId] = useState(params.get("seismic") ?? "");
  const [days, setDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [result, setResult] = useState<CorrelationResult | null>(null);

  const notice = (
    <p role="note" className="rounded-md border border-border bg-surface px-4 py-3">
      {t("seismic.notice")}
    </p>
  );
  const header = (
    <div className="space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight">{t("seismic.compare.title")}</h1>
      <p className="text-secondary">{t("seismic.compare.lead")}</p>
      {notice}
    </div>
  );

  if (streams.status === "loading")
    return (
      <div className="space-y-6">
        {header}
        <p role="status">{t("state.loading")}</p>
      </div>
    );
  if (streams.status === "error")
    return (
      <div className="space-y-6">
        {header}
        <p role="alert">{streams.error}</p>
      </div>
    );

  const sampled = streams.data.filter((s) => isSampledDeviceType(s.device?.deviceType.id));
  const particles = streams.data.filter((s) => !isSampledDeviceType(s.device?.deviceType.id));

  async function load(): Promise<void> {
    if (provider === null || particleId === "" || seismicId === "") return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const toTs = Math.floor(Date.now() / (60 * MINUTE_MS)) * 60 * MINUTE_MS;
      const fromTs = toTs - days * DAY_MS;
      // Frozen before any data is read: the hash fixes what will be tested.
      const frozen = freezePreRegistration(
        instantiateProtocol(EXPLORATORY_TEMPLATE_V2, {
          fromTs,
          toTs,
          registeredAt: new Date().toISOString(),
          particleStreamId: particleId,
          seismicStreamId: seismicId,
        }),
      );
      const [particle, seismic] = await Promise.all([
        readMinutes(provider, particleId, fromTs, toTs),
        readAllPages((q) => provider.readSampledMinutes(seismicId, q), fromTs, toTs),
      ]);
      const sources = async (id: string, rows: readonly { sessionId: string }[]) =>
        Promise.all(
          [...new Set(rows.map((r) => r.sessionId))].map((s) =>
            provider.getSession(id, s).then(
              (x) => x?.timeProvenance.source ?? "none",
              () => "none",
            ),
          ),
        );
      const timeSources = (
        await Promise.all([sources(particleId, particle), sources(seismicId, seismic)])
      ).flat();
      setLoaded({ frozen, particle, seismic, fromTs, toTs, timeSources });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function run(): void {
    if (loaded === null) return;
    setRunning(true);
    setError(null);
    // Yield first so the busy state is painted before the surrogate loop blocks the thread.
    setTimeout(() => {
      try {
        setResult(
          runExploratoryCorrelation(loaded.frozen, {
            particleStreamId: particleId,
            seismicStreamId: seismicId,
            timeSources: loaded.timeSources,
            particle: loaded.particle,
            seismic: loaded.seismic,
          }),
        );
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setRunning(false);
      }
    }, 0);
  }

  const select = (
    label: MessageKey,
    value: string,
    set: (v: string) => void,
    options: readonly StreamOption[],
  ): ReactNode => (
    <label className="flex flex-col gap-1">
      {t(label)}
      <select
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setLoaded(null);
          setResult(null);
        }}
        className="rounded-md border border-border bg-surface px-2 py-1"
      >
        <option value="">{t("seismic.compare.choose")}</option>
        {options.map((o) => (
          <option key={o.streamId} value={o.streamId}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  const binHours = EXPLORATORY_TEMPLATE_V2.aggregation.binMinutes / 60;
  const pSeries =
    loaded === null
      ? null
      : (() => {
          const byTs = new Map(loaded.particle.map((m) => [m.ts, m.n]));
          const x: number[] = [];
          const y: (number | null)[] = [];
          for (let ts = loaded.fromTs; ts < loaded.toTs; ts += MINUTE_MS) {
            x.push(ts / 1000);
            y.push(byTs.get(ts) ?? null);
          }
          return { x, y };
        })();
  const sSeries =
    loaded === null
      ? null
      : featureSeries(loaded.seismic, 0, "bandRms", loaded.fromTs, loaded.toTs);
  const flags = loaded === null ? null : countFlags(loaded.particle, loaded.seismic);

  return (
    <div className="space-y-8">
      {header}

      {sampled.length === 0 ? (
        <p>{t("seismic.compare.noSeismic")}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-6">
          {select("seismic.compare.particle", particleId, setParticleId, particles)}
          {select("seismic.compare.seismic", seismicId, setSeismicId, sampled)}
          <label className="flex flex-col gap-1">
            {t("seismic.compare.range")}
            <select
              value={days}
              onChange={(e) => {
                setDays(Number(e.target.value));
                setLoaded(null);
                setResult(null);
              }}
              className="rounded-md border border-border bg-surface px-2 py-1"
            >
              {RANGE_DAYS.map((d) => (
                <option key={d} value={d}>
                  {t("seismic.compare.days", { days: d })}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
            disabled={busy || particleId === "" || seismicId === ""}
            onClick={() => void load()}
          >
            {t("seismic.compare.load")}
          </button>
        </div>
      )}

      {busy && <p role="status">{t("state.loading")}</p>}
      {error !== null && <p role="alert">{error}</p>}

      {loaded !== null && pSeries !== null && sSeries !== null && flags !== null && (
        <>
          <section aria-label={t("seismic.compare.particleRate")}>
            <h2 className="mb-2 text-xl font-semibold">{t("seismic.compare.particleRate")}</h2>
            <TimeChart
              x={pSeries.x}
              y={pSeries.y}
              label={t("seismic.compare.particleRate")}
              unit={t("seismic.compare.particleUnit")}
            />
          </section>
          <section aria-label={t("seismic.compare.bandRms")}>
            <h2 className="mb-2 text-xl font-semibold">{t("seismic.compare.bandRms")}</h2>
            <TimeChart
              x={sSeries.x}
              y={sSeries.y}
              label={t("seismic.compare.bandRms")}
              unit={t("seismic.unit.counts")}
            />
          </section>

          <section aria-labelledby="flags-heading">
            <h2 id="flags-heading" className="mb-2 text-xl font-semibold">
              {t("seismic.compare.flags")}
            </h2>
            <p className="mb-3 text-secondary">{t("seismic.compare.flags.note")}</p>
            <ul>
              {REASONS.map((r) => (
                <li key={r}>
                  {t("seismic.compare.reasonCount", {
                    reason: t(`seismic.compare.reason.${r}` as MessageKey),
                    count: flags[r],
                  })}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="protocol-heading" className="space-y-2">
            <h2 id="protocol-heading" className="text-xl font-semibold">
              {t("seismic.protocol")}
            </h2>
            <p className="text-secondary">{t("seismic.protocol.note")}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>{t("seismic.protocol.hash")}</dt>
              <dd className="break-all font-mono text-sm">{loaded.frozen.hash}</dd>
              <dt>{t("seismic.protocol.template")}</dt>
              <dd className="break-all font-mono text-sm">
                {templateHash(EXPLORATORY_TEMPLATE_V2)}
              </dd>
              <dt>{t("seismic.protocol.family")}</dt>
              <dd>{familySize(loaded.frozen.protocol)}</dd>
            </dl>
            <details>
              <summary className="cursor-pointer underline">{t("seismic.protocol.show")}</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs">
                {loaded.frozen.canonical}
              </pre>
            </details>
            <button
              className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
              disabled={running}
              onClick={run}
            >
              {t("seismic.run")}
            </button>
            {running && (
              <p role="status">
                {t("seismic.running", { surrogates: EXPLORATORY_TEMPLATE_V2.null.surrogates })}
              </p>
            )}
          </section>
        </>
      )}

      {result !== null && (
        <section aria-labelledby="result-heading" className="space-y-3">
          <h2 id="result-heading" className="text-xl font-semibold">
            {t("seismic.result")}
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt>{t("seismic.result.best")}</dt>
            <dd>
              {result.best === null
                ? t("seismic.result.none")
                : t("seismic.result.bestValue", {
                    observable: result.best.observable,
                    lag: result.best.lagBins * binHours,
                    r: result.best.statistic.toFixed(3),
                    pairs: result.best.pairs,
                  })}
            </dd>
            <dt>{t("seismic.result.p")}</dt>
            <dd>{Number.isNaN(result.familyPValue) ? "—" : result.familyPValue.toFixed(3)}</dd>
            <dt>{t("seismic.result.alpha")}</dt>
            <dd>{result.alpha}</dd>
          </dl>
          {result.best !== null && (
            <p>{result.belowAlpha ? t("seismic.result.below") : t("seismic.result.above")}</p>
          )}
          {result.best !== null && (
            <figure>
              <figcaption className="mb-1">{t("seismic.result.null")}</figcaption>
              <NullHistogram
                values={result.nullDistribution}
                observed={Math.abs(result.best.statistic)}
              />
              <p className="text-sm text-secondary">{t("seismic.result.nullNote")}</p>
            </figure>
          )}
          {result.limitations.length > 0 && (
            <>
              <h3 className="font-semibold">{t("seismic.result.limitations")}</h3>
              <ul className="list-disc pl-6">
                {result.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

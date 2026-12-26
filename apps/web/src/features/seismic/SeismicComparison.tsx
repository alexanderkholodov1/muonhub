"use client";

/**
 * The seismic channel beside the particle rate (spec 0097 FR13–FR15): aligned charts, the minutes
 * the seismic channel flags as suspect, and the pre-registered exploratory correlation. Its plan is
 * stored before any data are read (spec 0115); the honesty notice is always shown. Nothing here is, or is presented as, earthquake prediction.
 */
import React, { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { v2 as dp } from "@muonhub/data-provider";
import { familySize } from "@muonhub/seismic";
import {
  canRun,
  listPlans,
  withOlder,
  readPlanData,
  registerPlan,
  runPlan,
  templateName,
  type PlanData,
  type PlanList,
  type PlanRun,
  type SpanChoice,
  type StoredPlan,
} from "@muonhub/app-core/seismic/plans";
import { REASONS, countFlags } from "@muonhub/app-core/seismic/flags";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage as providerMessage } from "@/lib/errors";
import { BUILD_VERSION } from "@/lib/build";
import { useAuth } from "@/features/auth/AuthProvider";
import { formatTime } from "@muonhub/app-core/dashboard/format";
import { t, type MessageKey } from "@/i18n/t";
import { TimeChart } from "@/features/dashboard/TimeChart";
import { listReadableStreams, type StreamOption } from "@muonhub/app-core/science/data";
import { MINUTE_MS, featureSeries, isSampledDeviceType } from "@muonhub/app-core/seismic/series";

/** What the analysis itself says of its data is shown as it is. */
const errorMessage = (e: unknown): string =>
  e instanceof Error && !(e instanceof dp.DataProviderError) ? e.message : providerMessage(e);

const RANGE_DAYS = [7, 14, 30] as const;
const CHOICES: readonly SpanChoice[] = (["past", "next"] as const).flatMap((when) =>
  RANGE_DAYS.map((days) => ({ when, days })),
);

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
  const { user } = useAuth();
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
  const [choice, setChoice] = useState(0);
  const [busy, setBusy] = useState(false);
  /** While a result is computed nothing else can be chosen: it belongs to the plan on screen. */
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<PlanData | null>(null);
  const [done, setDone] = useState<PlanRun | null>(null);
  const result = done?.result ?? null;

  const plansKey =
    provider === null || particleId === "" || seismicId === ""
      ? null
      : `seismic-plans:${particleId}:${seismicId}`;
  const plans = useResource(plansKey, async () => {
    if (provider === null) throw new Error("no provider");
    return listPlans(provider, particleId, seismicId);
  });
  /** The list with the older plans asked for; it belongs to the first page it was made from. */
  const [longer, setLonger] = useState<{ from: PlanList; list: PlanList } | null>(null);
  const planList =
    plans.status !== "ready"
      ? null
      : longer !== null && longer.from === plans.data
        ? longer.list
        : plans.data;

  async function readOlder(): Promise<void> {
    if (provider === null || plans.status !== "ready" || planList === null) return;
    const next = await listPlans(provider, particleId, seismicId, planList.older);
    setLonger({ from: plans.data, list: withOlder(planList, next) });
  }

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

  async function open(plan: StoredPlan): Promise<void> {
    if (provider === null) return;
    setLoaded(null);
    setDone(null);
    setLoaded(await readPlanData(provider, plan));
  }

  /** One thing at a time, with its error shown. */
  async function busyWith(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** The plan is stored first; if that fails, nothing is read. */
  async function store(): Promise<void> {
    const span = CHOICES[choice];
    if (provider === null || user === null || span === undefined) return;
    setLoaded(null);
    setDone(null);
    const plan = await registerPlan(provider, {
      particleId,
      seismicId,
      choice: span,
      authorUid: user.uid,
    });
    plans.reload();
    if (canRun(plan, plan.registeredAt)) await open(plan);
  }

  function run(): void {
    if (loaded === null) return;
    setRunning(true);
    setError(null);
    // Yield first so the busy state is painted before the surrogate loop blocks the thread.
    setTimeout(() => {
      runPlan(loaded, Date.now())
        .then(setDone, (e: unknown) => setError(errorMessage(e)))
        .finally(() => setRunning(false));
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
        disabled={running}
        onChange={(e) => {
          set(e.target.value);
          setLoaded(null);
          setDone(null);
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

  const plan = loaded?.plan ?? null;
  const binHours = (plan?.frozen.protocol.aggregation.binMinutes ?? 60) / 60;
  const pSeries =
    loaded === null
      ? null
      : (() => {
          const byTs = new Map(loaded.particle.map((m) => [m.ts, m.n]));
          const x: number[] = [];
          const y: (number | null)[] = [];
          for (let ts = loaded.plan.fromTs; ts < loaded.plan.toTs; ts += MINUTE_MS) {
            x.push(ts / 1000);
            y.push(byTs.get(ts) ?? null);
          }
          return { x, y };
        })();
  const sSeries =
    loaded === null
      ? null
      : featureSeries(loaded.seismic, 0, "bandRms", loaded.plan.fromTs, loaded.plan.toTs);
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
              value={choice}
              disabled={running}
              onChange={(e) => {
                setChoice(Number(e.target.value));
                setLoaded(null);
                setDone(null);
              }}
              className="rounded-md border border-border bg-surface px-2 py-1"
            >
              {CHOICES.map((c, i) => (
                <option key={`${c.when}${String(c.days)}`} value={i}>
                  {t(`seismic.compare.${c.when}`, { days: c.days })}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
            disabled={busy || running || particleId === "" || seismicId === ""}
            onClick={() => void busyWith(store)}
          >
            {t("seismic.compare.load")}
          </button>
        </div>
      )}

      {planList !== null && plansKey !== null && (
        <section aria-labelledby="plans-heading" className="space-y-2">
          <h2 id="plans-heading" className="text-xl font-semibold">
            {t("seismic.plans")}
          </h2>
          <p className="text-secondary">{t("seismic.plans.note")}</p>
          <p>
            {t("seismic.plans.count", { count: planList.plans.length })}
            {planList.older !== null && ` ${t("seismic.plans.more")}`}
            {planList.damaged > 0 && ` ${t("seismic.plans.damaged", { count: planList.damaged })}`}
          </p>
          <ul className="space-y-2">
            {planList.plans.map((p) => (
              <li key={p.frozen.hash} className="flex flex-wrap items-center gap-3">
                <span>
                  {t("seismic.plans.item", {
                    from: formatTime(p.fromTs),
                    to: formatTime(p.toTs),
                    at: formatTime(p.registeredAt),
                  })}{" "}
                  {t(p.beforeData ? "seismic.plans.before" : "seismic.plans.after")}
                </span>
                {canRun(p, Date.now()) ? (
                  <button
                    className="rounded-md border border-accent px-3 py-1.5 text-accent disabled:opacity-50"
                    disabled={busy || running}
                    onClick={() => void busyWith(() => open(p))}
                  >
                    {t("seismic.plans.open")}
                  </button>
                ) : (
                  <span className="text-secondary">{t("seismic.plans.waiting")}</span>
                )}
              </li>
            ))}
          </ul>
          {planList.older !== null && (
            <button
              className="rounded-md border border-border px-3 py-1.5 disabled:opacity-50"
              disabled={busy || running}
              onClick={() => void busyWith(readOlder)}
            >
              {t("seismic.plans.older")}
            </button>
          )}
        </section>
      )}
      {plans.status === "error" && plansKey !== null && <p role="alert">{plans.error}</p>}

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
            <p className="text-secondary">
              {t(
                loaded.plan.beforeData
                  ? "seismic.protocol.noteBefore"
                  : "seismic.protocol.noteAfter",
              )}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>{t("seismic.protocol.registered")}</dt>
              <dd>{formatTime(loaded.plan.registeredAt)}</dd>
              <dt>{t("seismic.protocol.hash")}</dt>
              <dd className="break-all font-mono text-sm">{loaded.plan.frozen.hash}</dd>
              <dt>{t("seismic.protocol.template")}</dt>
              <dd className="break-all font-mono text-sm">
                {templateName(loaded.plan.frozen.protocol)}
              </dd>
              <dt>{t("seismic.protocol.family")}</dt>
              <dd>{familySize(loaded.plan.frozen.protocol)}</dd>
            </dl>
            <details>
              <summary className="cursor-pointer underline">{t("seismic.protocol.show")}</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs">
                {loaded.plan.frozen.canonical}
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
                {t("seismic.running", { surrogates: loaded.plan.frozen.protocol.null.surrogates })}
              </p>
            )}
          </section>
        </>
      )}

      {done !== null && result !== null && (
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
            <dt>{t("seismic.result.covariates")}</dt>
            <dd>{result.usedCovariates.join(", ") || t("seismic.result.noCovariates")}</dd>
            <dt>{t("seismic.result.data")}</dt>
            <dd>
              {t("seismic.result.dataValue", {
                particle: done.minutes.particle,
                seismic: done.minutes.seismic,
                at: formatTime(done.ranAt),
              })}
            </dd>
            <dt>{t("seismic.result.dataHash")}</dt>
            <dd className="break-all font-mono text-sm">{done.dataHash}</dd>
            <dt>{t("seismic.result.version")}</dt>
            <dd>{BUILD_VERSION}</dd>
          </dl>
          <p>
            {t("seismic.result.scope", {
              count: `${String(Math.max(0, (planList?.ofParticle ?? 1) - 1))}${planList?.older == null ? "" : "+"}`,
            })}
          </p>
          <p>{t("seismic.result.late")}</p>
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

"use client";

/** `/app/lab` (spec 0102): the proofs of concept, shown only while the admin's flag is on. */
import React, { useState, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import {
  MIN_LEARN_HOURS,
  learnRate,
  simultaneousDeviations,
  type LearnedRate,
  type SimultaneousResult,
} from "@muonhub/physics";
import { SvgChart } from "@/features/science/SvgChart";
import {
  DAY_MS,
  HOUR_MS,
  listReadableStreams,
  readHourEntries,
  type StreamOption,
} from "@muonhub/app-core/science/data";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { useProofsOfConcept } from "@/lib/useProofsOfConcept";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { hourlyRates, learnHours } from "@muonhub/app-core/lab/rates";
import { TryDetector } from "./TryDetector";

const SPAN_DAYS = 90;
const time = (ms: number): string => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")}`;

export function LabPage(): ReactNode {
  const provider = useDataProvider();
  const on = useProofsOfConcept();
  const streams = useResource(provider === null || !on ? null : "lab:streams", async () =>
    provider === null ? [] : listReadableStreams(provider),
  );
  if (!on) return <p>{t("lab.off")}</p>;
  return (
    <div className="space-y-12">
      <div className="space-y-3">
        <h1 className="text-4xl font-semibold">{t("lab.title")}</h1>
        <p className="max-w-3xl text-secondary">{t("lab.lead")}</p>
      </div>
      <TryDetector />
      {streams.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {streams.status === "error" && <p role="alert">{streams.error}</p>}
      {streams.status === "ready" && (
        <>
          <Together streams={streams.data} />
          <Learned streams={streams.data} />
        </>
      )}
    </div>
  );
}

function useRun<T>(): {
  busy: boolean;
  error: string | null;
  result: T | null;
  run: (op: () => Promise<T>) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<T | null>(null);
  return {
    busy,
    error,
    result,
    run: async (op) => {
      setBusy(true);
      setError(null);
      try {
        setResult(await op());
      } catch (cause) {
        setResult(null);
        setError(errorMessage(cause));
      } finally {
        setBusy(false);
      }
    },
  };
}

function Together({ streams }: { streams: readonly StreamOption[] }): ReactNode {
  const provider = useDataProvider();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const { busy, error, result, run } = useRun<SimultaneousResult>();
  const stations = new Set(
    streams.filter((s) => chosen.includes(s.streamId)).map((s) => s.stationId),
  );
  const start = (): Promise<void> =>
    run(async () => {
      if (provider === null) throw new Error("no provider");
      const to = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const byStation = [...stations].map((stationId) =>
        streams.filter((s) => s.stationId === stationId && chosen.includes(s.streamId)),
      );
      return simultaneousDeviations(
        await Promise.all(
          byStation.map((own) =>
            Promise.all(
              own.map(async (s) =>
                hourlyRates(
                  await readHourEntries(provider, s.streamId, to - SPAN_DAYS * DAY_MS, to),
                ),
              ),
            ),
          ),
        ),
      );
    });
  return (
    <section aria-labelledby="together-title" className="space-y-4">
      <h2 id="together-title" className="text-2xl font-semibold">
        {t("lab.together.title")}
      </h2>
      <p className="max-w-3xl text-secondary">{t("lab.together.lead", { days: SPAN_DAYS })}</p>
      <fieldset className="space-y-1">
        <legend>{t("lab.together.pick")}</legend>
        {streams.map((s) => (
          <label key={s.streamId} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={chosen.includes(s.streamId)}
              onChange={(e) =>
                setChosen(
                  e.target.checked
                    ? [...chosen, s.streamId]
                    : chosen.filter((id) => id !== s.streamId),
                )
              }
            />
            {s.label}
          </label>
        ))}
      </fieldset>
      <Button disabled={busy || stations.size < 2} onClick={() => void start()}>
        {t("lab.together.run")}
      </Button>
      {error !== null && <p role="alert">{error}</p>}
      {result?.status === "not-computable" && <p role="status">{t("lab.together.short")}</p>}
      {result?.status === "ok" && (
        <>
          <p role="status">
            {t(result.runs.length === 0 ? "lab.together.none" : "lab.together.found", {
              count: result.runs.length,
            })}
          </p>
          <ul className="space-y-1">
            {result.runs.map((r) => (
              <li key={r.start}>
                {t(r.sign < 0 ? "lab.together.down" : "lab.together.up", {
                  from: time(r.start),
                  to: time(r.end),
                  z: r.strength.toFixed(1),
                })}{" "}
                {r.pValue === undefined
                  ? t("lab.together.noP")
                  : t("lab.together.p", { p: r.pValue.toFixed(3), shifts: result.shifts })}
              </li>
            ))}
          </ul>
          <SvgChart
            title={t("lab.together.chart")}
            xLabel={t("lab.time")}
            yLabel={t("lab.together.z")}
            timeX
            series={[
              {
                label: t("lab.together.z"),
                kind: "line",
                gapX: 1.5 * HOUR_MS,
                points: result.combined.map((p) => ({ x: p.hourStart, y: p.z })),
              },
            ]}
          />
          <p className="text-secondary">{t("lab.together.caveat")}</p>
        </>
      )}
    </section>
  );
}

function Learned({ streams }: { streams: readonly StreamOption[] }): ReactNode {
  const provider = useDataProvider();
  const [streamId, setStreamId] = useState("");
  const { busy, error, result, run } = useRun<LearnedRate>();
  const start = (): Promise<void> =>
    run(async () => {
      if (provider === null) throw new Error("no provider");
      const to = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      return learnRate(
        learnHours(await readHourEntries(provider, streamId, to - SPAN_DAYS * DAY_MS, to)),
      );
    });
  const perMinute = (v: number): string => (v * 60).toFixed(2);
  return (
    <section aria-labelledby="learned-title" className="space-y-4">
      <h2 id="learned-title" className="text-2xl font-semibold">
        {t("lab.learned.title")}
      </h2>
      <p className="max-w-3xl text-secondary">{t("lab.learned.lead")}</p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1">
          <span className="block">{t("lab.learned.detector")}</span>
          <select
            className="rounded-md border border-border bg-surface px-3 py-2"
            value={streamId}
            onChange={(e) => setStreamId(e.target.value)}
          >
            <option value="">{t("lab.learned.choose")}</option>
            {streams.map((s) => (
              <option key={s.streamId} value={s.streamId}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={busy || streamId === ""} onClick={() => void start()}>
          {t("lab.learned.run")}
        </Button>
      </div>
      {error !== null && <p role="alert">{error}</p>}
      {result?.status === "not-computable" && (
        <p role="status">
          {t("lab.learned.short", {
            have: result.trainHours + result.testHours,
            need: MIN_LEARN_HOURS,
          })}
        </p>
      )}
      {result?.status === "ok" && (
        <>
          <p role="status">{t(result.better ? "lab.learned.better" : "lab.learned.notBetter")}</p>
          <dl className="grid max-w-xl grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            {(["constant", "pressure", "learned", "floor"] as const).map((k) => (
              <React.Fragment key={k}>
                <dt>{t(`lab.learned.rms.${k}`)}</dt>
                <dd className="font-mono">{perMinute(result.rms[k])}</dd>
              </React.Fragment>
            ))}
          </dl>
          <SvgChart
            title={t("lab.learned.chart")}
            xLabel={t("lab.time")}
            yLabel={t("lab.learned.rate")}
            timeX
            series={[
              {
                label: t("lab.learned.measured"),
                kind: "points",
                points: result.test.map((p) => ({ x: p.hourStart, y: p.rate * 60 })),
              },
              {
                label: t("lab.learned.predicted"),
                kind: "line",
                gapX: 1.5 * HOUR_MS,
                points: result.test.map((p) => ({ x: p.hourStart, y: p.learned * 60 })),
              },
            ]}
          />
        </>
      )}
      <p className="text-secondary">{t("lab.learned.caveat", { test: result?.testHours ?? 0 })}</p>
    </section>
  );
}

"use client";

/**
 * `/app/coincidences` (spec 0095 FR16; B-M3-04): software coincidences between devices of one
 * station. Event times come from the live window collected while the page is open, from local
 * files (never uploaded) or from a synthetic demo. Window scan with accidentals and plateau, delay
 * histograms with proposed latency offsets, net rate ± σ, card and exports.
 */
import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  delayHistogram,
  makeCard,
  scanWindows,
  type DelayHistogram,
  type EventChannel,
  type HitPattern,
  type WindowScan,
} from "@muonhub/physics";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t, type MessageKey } from "@/i18n/t";
import { CardPanel } from "./CardPanel";
import { demoChannels, parseEventFile } from "@muonhub/app-core/science/coincidence-sources";
import { listReadableStreams, type StreamOption } from "@muonhub/app-core/science/data";
import { appBuild } from "@/lib/build";
import { SvgChart } from "./SvgChart";

type Role = "require" | "anyOf" | "veto" | "ignore";
type Source = "live" | "file" | "demo";

interface Channel {
  id: string;
  label: string;
  times: number[];
  offsetMs: number;
  role: Role;
}

/** "value ± σ", or a dash for what the data cannot give. */
const pmOf = (
  value: number | undefined,
  sigma: number | undefined,
  format: (v: number) => string,
): string =>
  value === undefined || sigma === undefined
    ? t("science.none")
    : t("science.pm", { value: format(value), sigma: format(sigma) });

const DEFAULT_WINDOWS = "1, 2, 4, 6, 8, 12, 16, 24, 32, 50, 100";

function parseWindows(text: string): number[] {
  return text
    .split(/[,; ]+/)
    .map(Number)
    .filter((v) => Number.isFinite(v) && v > 0);
}

export function CoincidencesPage(): ReactNode {
  const provider = useDataProvider();
  const streams = useResource<StreamOption[]>(
    provider === null ? null : "coinc-streams",
    async () => {
      if (provider === null) throw new Error("no provider");
      return listReadableStreams(provider);
    },
  );
  const [source, setSource] = useState<Source>("live");
  const [stationId, setStationId] = useState<string>("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [collecting, setCollecting] = useState(false);
  const [windowsText, setWindowsText] = useState(DEFAULT_WINDOWS);
  const [resolution, setResolution] = useState(1);
  const [anyMin, setAnyMin] = useState(1);
  const [maxLag, setMaxLag] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [result, setResult] = useState<{
    scan: WindowScan;
    delays: DelayHistogram[];
    pattern: HitPattern;
    windows: number[];
  } | null>(null);
  const scanChart = useRef<SVGSVGElement | null>(null);

  // Live window: subscribe to each chosen stream while collecting; events accumulate in memory only.
  const liveIds = useMemo(
    () => (source === "live" && collecting ? channels.map((c) => c.id) : []),
    [source, collecting, channels],
  );
  const liveKey = liveIds.join(",");
  useEffect(() => {
    if (provider === null || liveKey === "") return;
    const stops = liveKey.split(",").map((id) =>
      provider.subscribeLive(id, {
        onData: (e) =>
          setChannels((cs) =>
            cs.map((c) =>
              c.id === id && !c.times.includes(e.t)
                ? { ...c, times: [...c.times, e.t].sort((a, b) => a - b) }
                : c,
            ),
          ),
        onError: (err) => setError(errorMessage(err)),
        onInvalid: () => undefined,
      }),
    );
    return () => stops.forEach((s) => s());
  }, [provider, liveKey]);

  if (streams.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (streams.status === "error") return <p role="alert">{streams.error}</p>;
  const stations = [...new Map(streams.data.map((s) => [s.stationId, s.stationName])).entries()];
  const stationStreams = streams.data.filter((s) => s.stationId === stationId);

  function chooseStreams(ids: string[]): void {
    setChannels(
      ids.map((id) => ({
        id,
        label: stationStreams.find((s) => s.streamId === id)?.label ?? id,
        times: [],
        offsetMs: 0,
        role: "require",
      })),
    );
    setResult(null);
  }

  async function loadFiles(files: FileList | null): Promise<void> {
    if (files === null) return;
    const list: Channel[] = [];
    let left = 0;
    for (const f of [...files]) {
      const { times, skipped: bad } = parseEventFile(await f.text());
      left += bad;
      list.push({ id: f.name, label: f.name, times, offsetMs: 0, role: "require" });
    }
    setChannels(list);
    setSkipped(left);
    setResult(null);
  }

  function analyze(): void {
    setError(null);
    try {
      const req = channels.filter((c) => c.role === "require").map((c) => c.id);
      const any = channels.filter((c) => c.role === "anyOf").map((c) => c.id);
      const veto = channels.filter((c) => c.role === "veto").map((c) => c.id);
      const pattern: HitPattern = {
        require: req,
        ...(any.length > 0 ? { anyOf: { channels: any, min: Math.min(anyMin, any.length) } } : {}),
        ...(veto.length > 0 ? { veto } : {}),
      };
      const ev: EventChannel[] = channels.map((c) => ({
        id: c.id,
        times: c.times,
        offsetMs: c.offsetMs,
      }));
      const windows = parseWindows(windowsText);
      const scan = scanWindows(ev, pattern, windows, { resolutionMs: resolution });
      const ref = ev.find((c) => c.id === req[0]);
      const delays =
        ref === undefined
          ? []
          : ev
              .filter(
                (c) => c.id !== ref.id && channels.find((x) => x.id === c.id)?.role !== "ignore",
              )
              .map((c) => delayHistogram(ref, c, maxLag, Math.max(resolution, maxLag / 100)));
      setResult({ scan, delays, pattern, windows });
    } catch (e) {
      setError(errorMessage(e));
      setResult(null);
    }
  }

  const control = "rounded-md border border-border bg-surface px-2 py-1";
  const card =
    result === null
      ? null
      : makeCard({
          kind: "coincidences",
          inputs: channels.map((c) => ({
            streamId: c.id,
            viewId:
              source === "live"
                ? "live-window"
                : source === "file"
                  ? "local-file"
                  : "synthetic-demo",
            label: c.label,
            fromTs: c.times[0] ?? 0,
            toTs: c.times[c.times.length - 1] ?? 0,
          })),
          parameters: {
            source,
            pattern: result.pattern,
            halfWindowsMs: result.windows,
            resolutionMs: resolution,
            offsetsMs: Object.fromEntries(channels.map((c) => [c.id, c.offsetMs])),
            maxLagMs: maxLag,
          },
          provenances: [result.scan.provenance, ...result.delays.map((d) => d.provenance)],
          createdAt: Date.now(),
          ...(appBuild() === undefined ? {} : { build: appBuild() as string }),
        });
  const labelOf = (id: string): string => channels.find((c) => c.id === id)?.label ?? id;
  const plateau =
    result?.scan.plateauIndex === undefined
      ? undefined
      : result.scan.results[result.scan.plateauIndex];

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">{t("science.coinc.title")}</h1>
      <p className="text-secondary">{t("science.coinc.intro")}</p>

      <div role="group" aria-label={t("science.coinc.source")} className="flex flex-wrap gap-2">
        {(["live", "file", "demo"] as const).map((s) => (
          <button
            key={s}
            aria-pressed={source === s}
            className={`rounded-md border px-3 py-1.5 ${source === s ? "border-accent text-accent" : "border-border"}`}
            onClick={() => {
              setSource(s);
              setChannels([]);
              setCollecting(false);
              setResult(null);
            }}
          >
            {t(`science.coinc.source.${s}` as MessageKey)}
          </button>
        ))}
      </div>

      {source === "live" && (
        <section className="space-y-3">
          <label className="flex flex-col text-sm">
            {t("science.coinc.station")}
            <select
              className={control}
              value={stationId}
              onChange={(e) => {
                setStationId(e.target.value);
                setChannels([]);
              }}
            >
              <option value="">{t("science.none")}</option>
              {stations.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {stationStreams.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-sm">{t("science.coinc.devices")}</legend>
              {stationStreams.map((s) => (
                <label key={s.streamId} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={channels.some((c) => c.id === s.streamId)}
                    onChange={(e) =>
                      chooseStreams(
                        e.target.checked
                          ? [...channels.map((c) => c.id), s.streamId]
                          : channels.map((c) => c.id).filter((id) => id !== s.streamId),
                      )
                    }
                  />
                  {s.label}
                </label>
              ))}
            </fieldset>
          )}
          <button
            className="rounded-md border border-border px-3 py-1.5"
            disabled={channels.length < 2}
            onClick={() => setCollecting((c) => !c)}
          >
            {collecting ? t("science.coinc.stop") : t("science.coinc.collect")}
          </button>
          <p className="text-sm text-secondary">{t("science.coinc.liveNote")}</p>
        </section>
      )}
      {source === "file" && (
        <section className="space-y-2">
          <label className="flex flex-col text-sm">
            {t("science.coinc.files")}
            <input
              type="file"
              multiple
              accept=".csv,.txt,.tsv"
              onChange={(e) => void loadFiles(e.target.files)}
            />
          </label>
          <p className="text-sm text-secondary">{t("science.coinc.filesNote")}</p>
          {skipped > 0 && <p role="status">{t("science.coinc.skipped", { count: skipped })}</p>}
        </section>
      )}
      {source === "demo" && (
        <section className="space-y-2">
          <button
            className="rounded-md border border-border px-3 py-1.5"
            onClick={() => {
              const demo = demoChannels(1, 1);
              setChannels(
                demo.map((c) => ({
                  id: c.id,
                  label: c.id,
                  times: [...c.times],
                  offsetMs: 0,
                  role: "require",
                })),
              );
              setResult(null);
            }}
          >
            {t("science.coinc.demo")}
          </button>
          <p className="text-sm text-secondary">{t("science.coinc.demoNote")}</p>
        </section>
      )}

      {channels.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-secondary">
              <th>{t("science.coinc.channel")}</th>
              <th>{t("science.coinc.events")}</th>
              <th>{t("science.coinc.role")}</th>
              <th>{t("science.coinc.offset")}</th>
            </tr>
          </thead>
          <tbody>
            {channels.map((c, i) => (
              <tr key={c.id}>
                <td>{c.label}</td>
                <td className="font-mono">{c.times.length}</td>
                <td>
                  <select
                    className={control}
                    value={c.role}
                    onChange={(e) =>
                      setChannels((cs) =>
                        cs.map((x, j) => (j === i ? { ...x, role: e.target.value as Role } : x)),
                      )
                    }
                  >
                    {(["require", "anyOf", "veto", "ignore"] as const).map((r) => (
                      <option key={r} value={r}>
                        {t(`science.coinc.role.${r}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    className={`${control} w-24`}
                    type="number"
                    step="0.1"
                    value={c.offsetMs}
                    onChange={(e) =>
                      setChannels((cs) =>
                        cs.map((x, j) =>
                          j === i ? { ...x, offsetMs: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col text-sm">
          {t("science.coinc.windows")}
          <input
            className={`${control} w-72`}
            value={windowsText}
            onChange={(e) => setWindowsText(e.target.value)}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.coinc.resolution")}
          <input
            className={`${control} w-24`}
            type="number"
            step="0.001"
            value={resolution}
            onChange={(e) => setResolution(Number(e.target.value))}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.coinc.anyMin")}
          <input
            className={`${control} w-20`}
            type="number"
            min={1}
            value={anyMin}
            onChange={(e) => setAnyMin(Number(e.target.value))}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.coinc.maxLag")}
          <input
            className={`${control} w-24`}
            type="number"
            value={maxLag}
            onChange={(e) => setMaxLag(Number(e.target.value))}
          />
        </label>
        <button
          className="rounded-md border border-accent px-4 py-2 text-accent disabled:opacity-50"
          disabled={channels.filter((c) => c.times.length > 0).length < 2}
          onClick={analyze}
        >
          {t("science.coinc.analyze")}
        </button>
      </div>
      {error !== null && <p role="alert">{error}</p>}

      {result !== null && card !== null && (
        <>
          <SvgChart
            ref={scanChart}
            title={t("science.coinc.scan")}
            xLabel={t("science.coinc.axis.window")}
            yLabel={t("science.coinc.axis.rate")}
            timeX={false}
            series={[
              {
                label: t("science.coinc.observed"),
                kind: "line",
                points: result.scan.results.flatMap((r) =>
                  r.observationMs > 0
                    ? [{ x: r.halfWindowMs, y: r.observed / (r.observationMs / 1000) }]
                    : [],
                ),
              },
              {
                label: t("science.coinc.accidental"),
                kind: "line",
                points: result.scan.results.flatMap((r) =>
                  r.accidental === undefined
                    ? []
                    : [{ x: r.halfWindowMs, y: r.accidental / (r.observationMs / 1000) }],
                ),
              },
              {
                label: t("science.coinc.net"),
                kind: "points",
                points: result.scan.results.flatMap((r) =>
                  r.netRate === undefined || r.netRateSigma === undefined
                    ? []
                    : [{ x: r.halfWindowMs, y: r.netRate, err: r.netRateSigma }],
                ),
              },
            ]}
            {...(plateau === undefined
              ? {}
              : { vLines: [{ x: plateau.halfWindowMs, label: t("science.coinc.plateau") }] })}
          />
          <section className="rounded-md border border-border bg-surface p-4">
            <h2 className="mb-2 text-lg font-medium">{t("science.coinc.result")}</h2>
            {result.scan.sharedPauses !== undefined ? (
              <p>
                {t("science.coinc.sharedPauses", {
                  a: labelOf(result.scan.sharedPauses.channels[0]),
                  b: labelOf(result.scan.sharedPauses.channels[1]),
                  excess: (100 * result.scan.sharedPauses.excess).toFixed(1),
                })}
              </p>
            ) : plateau === undefined ? (
              <p>{t("science.coinc.noPlateau")}</p>
            ) : (
              <p className="font-mono">
                {t("science.coinc.netRate", {
                  rate: (result.scan.plateauNetRate as number).toExponential(3),
                  sigma: (result.scan.plateauNetRateSigma as number).toExponential(1),
                  window: plateau.halfWindowMs,
                })}
              </p>
            )}
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-secondary">
                  <th>{t("science.coinc.axis.window")}</th>
                  <th>{t("science.coinc.observed")}</th>
                  <th>{t("science.coinc.accLinear")}</th>
                  <th>{t("science.coinc.accidental")}</th>
                  <th>{t("science.coinc.net")}</th>
                  <th>{t("science.coinc.netRateCol")}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {result.scan.results.map((r) => (
                  <tr key={r.halfWindowMs}>
                    <td>{r.halfWindowMs}</td>
                    <td>{r.observed}</td>
                    <td>
                      {r.accidentalLinear === undefined
                        ? t("science.none")
                        : r.accidentalLinear.toFixed(1)}
                    </td>
                    <td>{pmOf(r.accidental, r.accidentalSigma, (v) => v.toFixed(1))}</td>
                    <td>{pmOf(r.net, r.netSigma, (v) => v.toFixed(1))}</td>
                    <td>{pmOf(r.netRate, r.netRateSigma, (v) => v.toExponential(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {result.delays.map((d) => (
            <div key={d.channel} className="space-y-2">
              <SvgChart
                title={t("science.coinc.delay", { channel: d.channel })}
                xLabel={t("science.coinc.axis.delay")}
                yLabel={t("science.coinc.axis.pairs")}
                series={[
                  {
                    label: d.channel,
                    kind: "bars",
                    points: d.edges.map((e, i) => ({ x: e + d.binMs / 2, y: d.counts[i] ?? 0 })),
                  },
                ]}
                {...(d.peakOffsetMs === undefined
                  ? {}
                  : { vLines: [{ x: d.peakOffsetMs, label: `${d.peakOffsetMs.toFixed(1)} ms` }] })}
                height={220}
              />
              {d.peakOffsetMs !== undefined && (
                <button
                  className="rounded-md border border-border px-3 py-1.5 text-sm"
                  onClick={() =>
                    setChannels((cs) =>
                      cs.map((c) =>
                        c.id === d.channel
                          ? { ...c, offsetMs: c.offsetMs + (d.peakOffsetMs as number) }
                          : c,
                      ),
                    )
                  }
                >
                  {t("science.coinc.applyOffset", { offset: d.peakOffsetMs.toFixed(1) })}
                </button>
              )}
            </div>
          ))}
          <CardPanel
            card={card}
            name="muonhub-coincidences"
            header={[
              "half_window_ms",
              "observed",
              "accidental_linear",
              "accidental",
              "accidental_sigma",
              "net",
              "net_sigma",
              "net_rate_per_s",
              "net_rate_sigma",
            ]}
            rows={result.scan.results.map((r) => [
              r.halfWindowMs,
              r.observed,
              r.accidentalLinear,
              r.accidental,
              r.accidentalSigma,
              r.net,
              r.netSigma,
              r.netRate,
              r.netRateSigma,
            ])}
            data={{ scan: result.scan, delays: result.delays }}
            chart={scanChart}
          />
        </>
      )}
      <p className="text-sm text-secondary">{t("science.coinc.honesty")}</p>
    </div>
  );
}

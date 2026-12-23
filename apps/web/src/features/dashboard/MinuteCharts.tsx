"use client";

/** Figures and charts of a stream's minutes, for its members' dashboard and the public page. */
import React, { type ReactNode } from "react";
import { Stat } from "@muonhub/ui";
import { t } from "@/i18n/t";
import { useChartView } from "./chart-view";
import { CHARTS, type ChartName } from "@muonhub/app-core/dashboard/chart-view";
import { ChartOptions } from "./ChartOptions";
import {
  MINUTE_MS,
  amplitudeUnit,
  coveragePercent,
  rangeStats,
  toChartData,
} from "@muonhub/app-core/dashboard/series";
import { TimeChart } from "./TimeChart";
import type { StreamMinutes } from "./useStreamMinutes";

function unitOf(name: ChartName, minutes: StreamMinutes["minutes"]): string {
  switch (name) {
    case "rate":
      return t("dashboard.chart.rate.unit");
    case "pressure":
      return t("unit.hPa");
    case "temperature":
      return t("unit.celsius");
    case "amplitude":
      return amplitudeUnit(minutes) ?? "";
    case "live":
      return t("unit.percent");
  }
}

export function MinuteCharts({ data }: { data: StreamMinutes }): ReactNode {
  const [view, setView] = useChartView();
  const stats = rangeStats(data.minutes, data.fromTs, data.toTs);
  const chart = toChartData(data.minutes);
  const span = Math.round((data.toTs - data.fromTs) / MINUTE_MS);
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label={t("dashboard.stat.rate")}
          loading={data.status === "loading"}
          {...(stats.meanPerMin === null || stats.sigmaPerMin === null
            ? {}
            : { value: `${stats.meanPerMin.toFixed(1)} ± ${stats.sigmaPerMin.toFixed(1)}` })}
          unit={t("dashboard.stat.rate.unit")}
          note={t("dashboard.stat.rate.note")}
        />
        <Stat
          label={t("dashboard.stat.coverage")}
          loading={data.status === "loading"}
          value={coveragePercent(stats.minutes, span)}
          unit={t("unit.percent")}
          note={t("dashboard.stat.coverage.note", { minutes: stats.minutes, span })}
        />
        <Stat
          label={t("dashboard.stat.pressure")}
          loading={data.status === "loading"}
          {...(stats.meanPressureHpa === null ? {} : { value: stats.meanPressureHpa.toFixed(1) })}
          unit={t("unit.hPa")}
        />
        <Stat
          label={t("dashboard.stat.temperature")}
          loading={data.status === "loading"}
          {...(stats.meanTemperatureC === null ? {} : { value: stats.meanTemperatureC.toFixed(1) })}
          unit={t("unit.celsius")}
        />
      </div>

      {data.status === "ready" && data.minutes.length === 0 ? (
        <p>{t("dashboard.empty")}</p>
      ) : (
        <section className="space-y-6">
          <ChartOptions view={view} onChange={setView} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {CHARTS.filter((name) => !view.hidden.includes(name)).map((name) => (
              <div key={name} className={name === "rate" ? "lg:col-span-2" : ""}>
                <h2 className="mb-2 text-lg font-medium">{t(`dashboard.chart.${name}`)}</h2>
                <TimeChart
                  x={chart.x}
                  y={name === "live" ? chart.livePercent : chart[name]}
                  label={t(`dashboard.chart.${name}`)}
                  unit={unitOf(name, data.minutes)}
                  kind={view.kind}
                  stacked={view.stacked}
                  {...(name === "rate" ? {} : { height: 180 })}
                />
                {name === "live" && (
                  <p className="mt-1 text-sm text-secondary">{t("dashboard.chart.live.note")}</p>
                )}
              </div>
            ))}
          </div>
          {view.stacked && <p className="text-secondary">{t("charts.stacked.note")}</p>}
        </section>
      )}
    </>
  );
}

"use client";

/** Figures and charts of a stream's minutes, for its members' dashboard and the public page. */
import React, { type ReactNode } from "react";
import { Stat } from "@muonhub/ui";
import { t } from "@/i18n/t";
import { MINUTE_MS, amplitudeUnit, coveragePercent, rangeStats, toChartData } from "./series";
import { TimeChart } from "./TimeChart";
import type { StreamMinutes } from "./useStreamMinutes";

export function MinuteCharts({ data }: { data: StreamMinutes }): ReactNode {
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
          <div>
            <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.rate")}</h2>
            <TimeChart
              x={chart.x}
              y={chart.rate}
              label={t("dashboard.chart.rate")}
              unit={t("dashboard.chart.rate.unit")}
            />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.pressure")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.pressure}
                label={t("dashboard.chart.pressure")}
                unit={t("unit.hPa")}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.temperature")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.temperature}
                label={t("dashboard.chart.temperature")}
                unit={t("unit.celsius")}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.amplitude")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.amplitude}
                label={t("dashboard.chart.amplitude")}
                unit={amplitudeUnit(data.minutes) ?? ""}
                height={180}
              />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-medium">{t("dashboard.chart.live")}</h2>
              <TimeChart
                x={chart.x}
                y={chart.livePercent}
                label={t("dashboard.chart.live")}
                unit={t("unit.percent")}
                height={180}
              />
              <p className="mt-1 text-sm text-secondary">{t("dashboard.chart.live.note")}</p>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

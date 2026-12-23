"use client";

import React, { type ReactNode } from "react";
import { t } from "@/i18n/t";
import {
  CHARTS,
  CHART_KINDS,
  type ChartKind,
  type ChartView,
} from "@muonhub/app-core/dashboard/chart-view";

export function ChartOptions({
  view,
  onChange,
}: {
  view: ChartView;
  onChange: (view: ChartView) => void;
}): ReactNode {
  return (
    <details>
      <summary className="cursor-pointer">{t("charts.options")}</summary>
      <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-4">
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1">{t("charts.shown")}</legend>
          {CHARTS.map((name) => (
            <label key={name} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!view.hidden.includes(name)}
                onChange={(e) =>
                  onChange({
                    ...view,
                    hidden: e.target.checked
                      ? view.hidden.filter((h) => h !== name)
                      : [...view.hidden, name],
                  })
                }
              />
              {t(`dashboard.chart.${name}`)}
            </label>
          ))}
        </fieldset>
        <label className="space-y-1">
          <span className="block">{t("charts.kind")}</span>
          <select
            className="rounded-md border border-border bg-surface px-3 py-2"
            value={view.kind}
            onChange={(e) => onChange({ ...view, kind: e.target.value as ChartKind })}
          >
            {CHART_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`charts.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2">
          <input
            type="checkbox"
            checked={view.stacked}
            onChange={(e) => onChange({ ...view, stacked: e.target.checked })}
          />
          {t("charts.stacked")}
        </label>
      </div>
    </details>
  );
}

"use client";

/** What an experiment is (spec 0110): the explanation, its dates and the route. */
import React, { type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { formatTime } from "@muonhub/app-core/dashboard/format";
import { t } from "@/i18n/t";

export function ExperimentSummary({ experiment: e }: { experiment: v2.Experiment }): ReactNode {
  return (
    <section className="max-w-3xl space-y-4">
      <p className="whitespace-pre-line">{e.description}</p>
      {e.startedAt !== undefined && (
        <p className="text-secondary">
          {e.endedAt === undefined
            ? t("experiment.since", { from: formatTime(e.startedAt) })
            : t("experiment.dates", { from: formatTime(e.startedAt), to: formatTime(e.endedAt) })}
        </p>
      )}
      {e.route !== undefined && (
        <details>
          <summary className="cursor-pointer">{t("experiment.route")}</summary>
          <ol className="mt-2 space-y-1 font-mono text-sm">
            {e.route.map((p, i) => (
              <li key={i}>
                {t("experiment.route.point", { lat: p.lat, lon: p.lon, altitude: p.altitudeM })}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

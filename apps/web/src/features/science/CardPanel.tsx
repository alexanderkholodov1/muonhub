"use client";

/**
 * The reproducible parameter card of a result and its export buttons (spec 0095 FR8, B-M3-08).
 */
import React, { useState, type ReactNode, type RefObject } from "react";
import type { ParameterCard } from "@muonhub/physics";
import { t } from "@/i18n/t";
import { errorMessage } from "@/lib/errors";
import { exportCsv, exportJson, exportPng } from "./export";

export interface CardPanelProps {
  readonly card: ParameterCard;
  readonly name: string;
  readonly header: readonly string[];
  readonly rows: readonly (readonly (number | string | undefined | null)[])[];
  readonly data: unknown;
  readonly chart: RefObject<SVGSVGElement | null>;
}

export function CardPanel(props: CardPanelProps): ReactNode {
  const [error, setError] = useState<string | null>(null);
  const button = "rounded-md border border-border px-3 py-1.5";
  return (
    <section className="space-y-3 rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-4 text-lg font-medium">{t("science.card.title")}</h3>
        <button
          className={button}
          onClick={() => exportCsv(props.name, props.card, props.header, props.rows)}
        >
          {t("science.export.csv")}
        </button>
        <button className={button} onClick={() => exportJson(props.name, props.card, props.data)}>
          {t("science.export.json")}
        </button>
        <button
          className={button}
          onClick={() => {
            const svg = props.chart.current;
            if (svg === null) return;
            setError(null);
            exportPng(props.name, svg, props.card).catch((e: unknown) => setError(errorMessage(e)));
          }}
        >
          {t("science.export.png")}
        </button>
      </div>
      {error !== null && <p role="alert">{error}</p>}
      <p className="text-sm text-secondary">{t("science.card.note")}</p>
      <pre className="max-h-64 overflow-auto rounded bg-background p-3 text-xs">
        {JSON.stringify(props.card, null, 2)}
      </pre>
    </section>
  );
}

"use client";

/** How the charts are drawn (spec 0094 FR3): which ones, the shape, and whether gaps are removed. */
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

export const CHARTS = ["rate", "pressure", "temperature", "amplitude", "live"] as const;
export type ChartName = (typeof CHARTS)[number];
export const CHART_KINDS = ["line", "linePoints", "points", "step", "area", "bars"] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

const ViewSchema = z.object({
  hidden: z.array(z.enum(CHARTS)),
  kind: z.enum(CHART_KINDS),
  /** The recorded minutes side by side, without the time in between. */
  stacked: z.boolean(),
});
export type ChartView = z.infer<typeof ViewSchema>;

export const DEFAULT_VIEW: ChartView = { hidden: [], kind: "line", stacked: false };
const KEY = "muonhub.charts";

export function readView(text: string | null): ChartView {
  if (text === null) return DEFAULT_VIEW;
  try {
    const parsed = ViewSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
}

/** Kept in this browser only. */
export function useChartView(): [ChartView, (view: ChartView) => void] {
  const [view, setView] = useState(DEFAULT_VIEW);
  useEffect(() => {
    try {
      setView(readView(localStorage.getItem(KEY)));
    } catch {
      // Storage blocked by the browser: the defaults stay.
    }
  }, []);
  const save = useCallback((next: ChartView) => {
    setView(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Not kept for the next visit; it still applies to this one.
    }
  }, []);
  return [view, save];
}

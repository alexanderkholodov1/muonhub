"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_VIEW, readView, type ChartView } from "@muonhub/app-core/dashboard/chart-view";

const KEY = "muonhub.charts";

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

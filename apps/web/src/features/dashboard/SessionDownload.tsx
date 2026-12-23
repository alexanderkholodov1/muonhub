"use client";

/** One recording session as CSV or JSON (spec 0094 FR4). */
import React, { useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { saveBlob } from "@/lib/save-blob";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { MINUTE_MS, minutesToCsv } from "@muonhub/app-core/dashboard/series";
import { readRange } from "./useStreamMinutes";

export function SessionDownload({
  streamId,
  session,
}: {
  streamId: string;
  session: v2.Session;
}): ReactNode {
  const provider = useDataProvider();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download(format: "csv" | "json"): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setError(null);
    try {
      const from = Math.floor(session.startedAt / MINUTE_MS) * MINUTE_MS;
      const to = (session.endedAt ?? Date.now()) + MINUTE_MS;
      // Two sessions can touch the same minute; each file holds only its own.
      const rows = (await readRange(provider, streamId, from, to)).filter(
        (m) => m.sessionId === session.id,
      );
      const text =
        format === "csv" ? minutesToCsv(rows) : JSON.stringify({ session, minutes: rows }, null, 1);
      saveBlob(
        new Blob([text], { type: format === "csv" ? "text/csv" : "application/json" }),
        `muonhub-${streamId}-${session.id}.${format}`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex gap-3">
      {(["csv", "json"] as const).map((format) => (
        <button
          key={format}
          className="underline disabled:opacity-50"
          disabled={busy}
          aria-label={t("dashboard.session.download", {
            format: format.toUpperCase(),
            time: new Date(session.startedAt).toISOString().slice(0, 16),
          })}
          onClick={() => void download(format)}
        >
          {format.toUpperCase()}
        </button>
      ))}
      {error !== null && <span role="alert">{error}</span>}
    </span>
  );
}

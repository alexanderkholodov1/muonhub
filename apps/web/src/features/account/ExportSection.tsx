"use client";

import React, { useState, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { saveBlob } from "@/lib/save-blob";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { exportAccount } from "@muonhub/app-core/account/export";

export function ExportSection(): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(): Promise<void> {
    if (provider === null || user === null) return;
    setMinutes(0);
    setError(null);
    try {
      const day = new Date().toISOString().slice(0, 10);
      saveBlob(await exportAccount(provider, user.uid, setMinutes), `muonhub-account-${day}.json`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setMinutes(null);
    }
  }

  return (
    <section aria-labelledby="export-title" className="space-y-3 border-t border-border pt-6">
      <h2 id="export-title" className="text-2xl font-semibold">
        {t("export.title")}
      </h2>
      <p className="text-secondary">{t("export.lead")}</p>
      <Button variant="secondary" disabled={minutes !== null} onClick={() => void run()}>
        {t("export.button")}
      </Button>
      {minutes !== null && <p role="status">{t("export.progress", { count: minutes })}</p>}
      {error !== null && <p role="alert">{error}</p>}
    </section>
  );
}

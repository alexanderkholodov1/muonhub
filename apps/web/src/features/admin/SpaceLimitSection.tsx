"use client";

/** An admin raises someone's space for complete recordings (spec 0108 FR4). */
import React, { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { formatSize } from "@muonhub/app-core/recordings/pieces";

const field = "block rounded-md border border-border bg-surface px-3 py-2";

export function SpaceLimitSection(): ReactNode {
  const provider = useDataProvider();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (provider === null) return;
    const form = new FormData(event.currentTarget);
    const mb = Number(form.get("mb"));
    if (!Number.isInteger(mb) || mb < 1 || mb * 1e6 > v2.TOTAL_SPACE_BYTES) {
      setMessage({ ok: false, text: t("admin.space.invalid") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const uid = await provider.findUidByUsername(String(form.get("username") ?? "").trim());
      if (uid === null) setMessage({ ok: false, text: t("admin.space.notFound") });
      else {
        await provider.setStorageLimit(uid, mb * 1e6);
        setMessage({ ok: true, text: t("admin.space.saved") });
      }
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="space-admin-title" className="space-y-4">
      <h2 id="space-admin-title" className="text-2xl font-semibold">
        {t("admin.space.title")}
      </h2>
      <p className="text-secondary">
        {t("admin.space.lead", { space: formatSize(v2.PERSON_SPACE_BYTES) })}
      </p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void save(e)}>
        <label className="space-y-1">
          <span>{t("admin.space.username")}</span>
          <input name="username" required maxLength={40} className={field} />
        </label>
        <label className="space-y-1">
          <span>{t("admin.space.mb")}</span>
          <input name="mb" type="number" min={1} max={700} required className={field} />
        </label>
        <Button type="submit" disabled={busy}>
          {t("admin.space.save")}
        </Button>
      </form>
      {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}

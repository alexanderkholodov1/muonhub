"use client";

/**
 * Account settings (v5 parity, "User Settings"): the display name shown to fellow members, and
 * account deletion (spec 0099 FR10). The
 * email is the sign-in identity and is not changed here; the language is switched in the header.
 */
import React, { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@muonhub/ui";
import { v2 as dp } from "@muonhub/data-provider";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { DeleteAccount } from "./DeleteAccount";
import { ExportSection } from "./ExportSection";
import { OwnStorageSection } from "@/features/recordings/OwnStorage";
import { SpaceSection } from "@/features/recordings/Space";

export function AccountPage(): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const profile = useResource(provider !== null && user !== null ? user.uid : null, async () => {
    if (provider === null || user === null) throw new dp.DataProviderError("unauthenticated");
    return provider.getUser(user.uid);
  });

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (provider === null || user === null) return;
    const name = String(new FormData(event.currentTarget).get("displayName") ?? "").trim();
    if (name === "") {
      setMessage({ ok: false, text: t("account.nameRequired") });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await provider.updateDisplayName(user.uid, name);
      await provider.publishPublicProfile();
      setMessage({ ok: true, text: t("account.saved") });
      profile.reload();
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-4xl font-semibold">{t("account.title")}</h1>
      {profile.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {profile.status === "error" && <p role="alert">{profile.error}</p>}
      {profile.status === "ready" && profile.data === null && (
        <Link className="underline" href="/signup">
          {t("auth.finishProfile")}
        </Link>
      )}
      {profile.status === "ready" && profile.data !== null && (
        <form className="space-y-4" onSubmit={(e) => void save(e)}>
          <p>
            <span className="text-secondary">{t("account.email")}</span> {user?.email}
          </p>
          <p>
            <span className="text-secondary">{t("account.username")}</span> {profile.data.username}
          </p>
          <label className="block space-y-1">
            <span>{t("auth.displayName")}</span>
            <input
              name="displayName"
              defaultValue={profile.data.displayName}
              maxLength={80}
              required
              className="block w-full rounded-md border border-border bg-surface px-3 py-2"
            />
          </label>
          <Button type="submit" disabled={saving}>
            {t("account.save")}
          </Button>
          {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
        </form>
      )}
      {profile.status === "ready" && profile.data !== null && (
        <>
          <SpaceSection />
          <OwnStorageSection />
          <ExportSection />
        </>
      )}
      {profile.status === "ready" && profile.data !== null && (
        <DeleteAccount username={profile.data.username} email={user?.email ?? null} />
      )}
    </div>
  );
}

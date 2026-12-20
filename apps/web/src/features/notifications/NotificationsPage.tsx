"use client";

/**
 * The notification centre (spec 0105 FR2): the signed-in person's notifications, newest first;
 * one is marked read or deleted. The jobs write them; nothing here creates one.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { Button } from "@muonhub/ui";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Body({ n }: { n: v2.Notification }): ReactNode {
  if (n.kind === "silence") {
    return (
      <>
        {t("notifications.silence", { since: when.format(n.since) })}{" "}
        <Link className="underline" href={`/app/stream?id=${n.streamId}`}>
          {t("notifications.openStream")}
        </Link>
      </>
    );
  }
  return <>{t("notifications.integrity", { day: n.day, count: String(n.findings) })}</>;
}

export function NotificationsPage(): ReactNode {
  const provider = useDataProvider();
  const list = useResource(provider === null ? null : "notifications", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.listMyNotifications();
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(id: string, action: (id: string) => Promise<void>): Promise<void> {
    setBusy(id);
    setError(null);
    try {
      await action(id);
      list.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="notifications-title" className="space-y-6">
      <h1 id="notifications-title" className="text-3xl font-semibold">
        {t("notifications.title")}
      </h1>
      {error !== null ? <p role="alert">{error}</p> : null}
      {list.status === "loading" ? <p role="status">{t("state.loading")}</p> : null}
      {list.status === "error" ? <p role="alert">{list.error}</p> : null}
      {list.status === "ready" && list.data.items.length === 0 ? (
        <p className="text-muted">{t("notifications.empty")}</p>
      ) : null}
      {list.status === "ready" && list.data.items.length > 0 ? (
        <ul className="space-y-3">
          {list.data.items.map((n) => (
            <li
              key={n.id}
              className={`space-y-2 rounded-md border border-border p-4 ${n.readAt === undefined ? "bg-surface" : ""}`}
            >
              <p>
                {n.readAt === undefined ? (
                  <strong className="mr-2">{t("notifications.unread")}</strong>
                ) : null}
                <Body n={n} />
              </p>
              <p className="text-sm text-muted">{when.format(n.createdAt)}</p>
              <div className="flex gap-3">
                {n.readAt === undefined ? (
                  <Button
                    variant="secondary"
                    disabled={busy !== null}
                    loading={busy === n.id}
                    onClick={() => void act(n.id, (id) => provider!.markNotificationRead(id))}
                  >
                    {t("notifications.markRead")}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void act(n.id, (id) => provider!.deleteNotification(id))}
                >
                  {t("notifications.delete")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

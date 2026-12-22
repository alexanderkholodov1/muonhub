"use client";

/** Hand over, delete and restore a station (spec 0106). Shown to its owner only. */
import React, { useState, type ReactNode } from "react";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { Button } from "@muonhub/ui";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { Field } from "./form-fields";

const panel = "space-y-4 rounded-md border border-border bg-surface p-6";

function useBusy(): {
  busy: boolean;
  error: string | null;
  run: (action: () => Promise<void>) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function TransferSection({ station }: { station: v2.Station }): ReactNode {
  const provider = useDataProvider();
  const [username, setUsername] = useState("");
  const { busy, error, run } = useBusy();
  const offer = useResource(provider === null ? null : `${station.id}:offer`, async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    const o = await provider.getOwnershipOffer(station.id);
    if (o === null) return null;
    const profile = await provider.getPublicProfile(o.to).catch(() => null);
    return { to: profile?.displayName ?? o.to.slice(0, 6) };
  });

  function send(): void {
    if (provider === null) return;
    void run(async () => {
      const uid = await provider.findUidByUsername(username.trim());
      if (uid === null) throw new Error(t("station.memberUnknown"));
      await provider.offerOwnership(station.id, uid);
      setUsername("");
      offer.reload();
    });
  }

  return (
    <section aria-label={t("station.transferTitle")} className={panel}>
      <h2 className="text-2xl font-semibold">{t("station.transferTitle")}</h2>
      <p className="text-secondary">{t("station.transferHelp")}</p>
      {error !== null && <p role="alert">{error}</p>}
      {offer.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {offer.status === "error" && <p role="alert">{offer.error}</p>}
      {offer.status === "ready" && offer.data !== null && (
        <>
          <p role="status">{t("station.offerPending", { name: offer.data.to })}</p>
          <Button
            size="lg"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await provider?.removeOwnershipOffer(station.id);
                offer.reload();
              })
            }
          >
            {t("station.offerWithdraw")}
          </Button>
        </>
      )}
      {offer.status === "ready" && offer.data === null && (
        <>
          <Field
            id="offer-username"
            label={t("station.transferRecipient")}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <Button
            size="lg"
            variant="secondary"
            disabled={busy || username.trim() === ""}
            onClick={send}
          >
            {t("station.offerSend")}
          </Button>
        </>
      )}
    </section>
  );
}

export function DeleteStationSection({ station }: { station: v2.Station }): ReactNode {
  const provider = useDataProvider();
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useBusy();
  return (
    <section aria-label={t("station.deleteTitle")} className={panel}>
      <h2 className="text-2xl font-semibold">{t("station.deleteTitle")}</h2>
      <p className="text-secondary">{t("station.deleteHelp")}</p>
      {error !== null && <p role="alert">{error}</p>}
      <Field
        id="delete-station-name"
        label={t("station.deleteConfirm", { name: station.name })}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <Button
        size="lg"
        variant="secondary"
        disabled={busy || typed.trim() !== station.name.trim()}
        onClick={() =>
          void run(async () => {
            await provider?.deleteStation(station.id);
            window.location.assign("/app");
          })
        }
      >
        {t("station.deleteButton")}
      </Button>
    </section>
  );
}

/** Deleted stations that can still come back; nothing is shown when there are none. */
export function DeletedStations({
  list,
  scope,
  onRestored,
}: {
  list: (provider: dp.DataProviderV2) => Promise<v2.Station[]>;
  scope: string;
  onRestored: () => void;
}): ReactNode {
  const provider = useDataProvider();
  const { busy, error, run } = useBusy();
  const deleted = useResource(provider === null ? null : `deleted:${scope}`, async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return list(provider);
  });
  if (deleted.status === "error") return <p role="alert">{deleted.error}</p>;
  if (deleted.status !== "ready" || deleted.data.length === 0) return null;
  return (
    <section aria-label={t("stations.deletedTitle")} className={panel}>
      <h2 className="text-2xl font-semibold">{t("stations.deletedTitle")}</h2>
      {error !== null && <p role="alert">{error}</p>}
      <ul className="space-y-4">
        {deleted.data.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-4">
            <span>
              {s.name}{" "}
              <span className="text-secondary">
                {t("stations.deletedUntil", {
                  date: new Date((s.deletedAt ?? 0) + v2.RESTORE_WINDOW_MS)
                    .toISOString()
                    .slice(0, 10),
                })}
              </span>
            </span>
            <Button
              size="lg"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await provider?.restoreStation(s.id);
                  deleted.reload();
                  onRestored();
                })
              }
            >
              {t("stations.restore")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

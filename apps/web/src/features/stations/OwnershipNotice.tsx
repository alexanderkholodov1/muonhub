"use client";

/** Stations offered to the signed-in user: they accept or decline (spec 0106 FR2). */
import React, { useState, type ReactNode } from "react";
import { v2 as dp } from "@muonhub/data-provider";
import { Button } from "@muonhub/ui";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { useAuth } from "@/features/auth/AuthProvider";

export function OwnershipNotice({ onAccepted }: { onAccepted?: () => void }): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = provider !== null && user !== null ? `offers:${user.uid}` : null;
  const offers = useResource(key, async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return (await provider.listOffersToMe()).items;
  });

  async function answer(stationId: string, accept: boolean): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setError(null);
    try {
      if (accept) await provider.acceptOwnership(stationId);
      else await provider.removeOwnershipOffer(stationId);
      offers.reload();
      if (accept) onAccepted?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (offers.status === "error") return <p role="alert">{offers.error}</p>;
  if (offers.status !== "ready" || (offers.data.length === 0 && error === null)) return null;
  return (
    <div className="space-y-4 rounded-md border border-border bg-surface-2 p-6">
      {error !== null && <p role="alert">{error}</p>}
      {offers.data.map((offer) => (
        <div key={offer.stationId} className="space-y-3">
          <p role="status">{t("station.offerNotice", { name: offer.stationName })}</p>
          <div className="flex flex-wrap gap-4">
            <Button size="lg" disabled={busy} onClick={() => void answer(offer.stationId, true)}>
              {t("station.offerAccept")}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              disabled={busy}
              onClick={() => void answer(offer.stationId, false)}
            >
              {t("station.offerDecline")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

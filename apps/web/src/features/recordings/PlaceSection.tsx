"use client";

/** Where an imported recording belongs (spec 0110 FR4): MuonHub hints, the owner decides. */
import React, { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@muonhub/ui";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { suggestExperiment } from "@muonhub/app-core/recordings/suggest";

export function PlaceSection({
  stream,
  station,
  minutes,
  onMoved,
}: {
  stream: v2.Stream;
  station: v2.Station;
  minutes: readonly v2.MinuteRecord[];
  onMoved: () => void;
}): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [to, setTo] = useState(station.id);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const hint = useMemo(
    () => (station.experiment === undefined ? suggestExperiment(minutes) : null),
    [station, minutes],
  );
  const mine = useResource(
    provider === null || user === null ? null : `places:${user.uid}`,
    async () => {
      if (provider === null) throw new dp.DataProviderError("unauthenticated");
      return (await provider.listMyStations()).items.filter((s) => s.deletedAt === undefined);
    },
  );
  if (provider === null || user === null || station.ownerUid !== user.uid) return null;
  const places = mine.status === "ready" ? mine.data : [station];

  async function move(): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setMessage(null);
    try {
      await provider.moveHistoryStream(stream.id, to);
      const name = places.find((p) => p.id === to)?.name ?? "";
      setMessage({ ok: true, text: t("place.moved", { name }) });
      onMoved();
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="place-title" className="space-y-4">
      <h2 id="place-title" className="text-lg font-medium">
        {t("place.title")}
      </h2>
      <p className="text-secondary">{t("place.lead")}</p>
      {hint !== null && (
        <p role="status" className="rounded-md border border-border bg-surface px-4 py-3">
          {hint.kind === "pressure"
            ? t("place.suggest.pressure", { span: hint.span })
            : t("place.suggest.rate", { factor: hint.factor })}
        </p>
      )}
      {mine.status === "error" && <p role="alert">{mine.error}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block">{t("place.choose")}</span>
          <select
            className="rounded-md border border-border bg-surface px-3 py-2"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          >
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {t(p.experiment === undefined ? "place.station" : "place.experiment", {
                  name: p.name,
                })}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={busy || to === station.id} onClick={() => void move()}>
          {t("place.move")}
        </Button>
        <Link className="underline" href="/app/station/new?kind=experiment">
          {t("place.new")}
        </Link>
      </div>
      {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}

"use client";

/** Stations MuonHub keeps because nobody owns them (spec 0106 FR3): an admin finds them an owner. */
import React, { type ReactNode } from "react";
import Link from "next/link";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { DeletedStations } from "@/features/stations/OwnershipSections";
import { t } from "@/i18n/t";

export function CustodySection(): ReactNode {
  const provider = useDataProvider();
  const custody = useResource(provider === null ? null : "custody", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return (await provider.listCustodyStations()).items.filter((s) => s.deletedAt === undefined);
  });
  return (
    <section aria-labelledby="custody-title" className="space-y-4">
      <h2 id="custody-title" className="text-2xl font-semibold">
        {t("admin.custody.title")}
      </h2>
      <p className="text-secondary">{t("admin.custody.lead")}</p>
      {custody.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {custody.status === "error" && <p role="alert">{custody.error}</p>}
      {custody.status === "ready" && custody.data.length === 0 && <p>{t("admin.custody.none")}</p>}
      {custody.status === "ready" && custody.data.length > 0 && (
        <ul className="space-y-2">
          {custody.data.map((s) => (
            <li key={s.id}>
              <Link className="underline" href={`/app/station?id=${encodeURIComponent(s.id)}`}>
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <DeletedStations
        scope="custody"
        list={async (p) =>
          (await p.listCustodyStations()).items.filter((s) => s.deletedAt !== undefined)
        }
        onRestored={custody.reload}
      />
    </section>
  );
}

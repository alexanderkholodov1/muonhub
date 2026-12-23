"use client";

/** The space of a person for complete recordings (spec 0108 FR4, FR5): use, how long it lasts, notice. */
import React, { type ReactNode } from "react";
import Link from "next/link";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t } from "@/i18n/t";
import { DAY_MS, formatSize, sizeOf } from "@muonhub/app-core/recordings/pieces";

const NEAR = 0.8;
const NEAR_DAYS = 7;

const level = (bytes: number, limit: number, days: number | null): "full" | "near" | null => {
  // One piece is about 0.7 MB: with less room than that the next one does not fit.
  if (bytes + 1_000_000 > limit) return "full";
  if (bytes > limit * NEAR || (days !== null && days < NEAR_DAYS)) return "near";
  return null;
};

export function SpaceSection(): ReactNode {
  const provider = useDataProvider();
  const space = useResource(provider === null ? null : "space", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    const overview = await provider.getStorageOverview();
    const fromTs = Date.now() - 7 * DAY_MS;
    const recent = await Promise.all(
      overview.stations.map(async ({ stationId }) => {
        const streams = (await provider.listStreams(stationId)).items;
        return Promise.all(streams.map((s) => provider.listRawPieces(s.id, { fromTs })));
      }),
    );
    const pieces = recent.flat().flatMap((r) => r.items);
    const start = pieces.reduce((min, p) => Math.min(min, p.fromTs), Date.now());
    const span = Math.max(1, (Date.now() - start) / DAY_MS);
    const perDay = sizeOf(pieces) / span;
    const left = Math.max(0, overview.limitBytes - overview.bytes);
    return { ...overview, days: perDay > 0 ? Math.floor(left / perDay) : null };
  });
  return (
    <section
      id="space"
      aria-labelledby="space-title"
      className="space-y-3 border-t border-border pt-6"
    >
      <h2 id="space-title" className="text-2xl font-semibold">
        {t("space.title")}
      </h2>
      {space.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {space.status === "error" && <p role="alert">{space.error}</p>}
      {space.status === "ready" && (
        <>
          <label className="block space-y-1">
            <span>
              {t("space.used", {
                used: formatSize(space.data.bytes),
                limit: formatSize(space.data.limitBytes),
              })}
            </span>
            <progress
              className="block w-full"
              max={space.data.limitBytes}
              value={Math.min(space.data.bytes, space.data.limitBytes)}
            />
          </label>
          <SpaceLevel level={level(space.data.bytes, space.data.limitBytes, space.data.days)} />
          <p className="text-secondary">
            {space.data.days === null
              ? t("space.idle")
              : t("space.left", { days: space.data.days })}
          </p>
          {space.data.stations.length > 0 && (
            <>
              <ul className="space-y-1">
                {space.data.stations.map((s) => (
                  <li key={s.stationId} className="flex flex-wrap gap-x-4">
                    <Link
                      className="underline"
                      href={`/app/station?id=${encodeURIComponent(s.stationId)}`}
                    >
                      {s.name}
                    </Link>
                    <span>{t("space.station", { size: formatSize(s.bytes) })}</span>
                  </li>
                ))}
              </ul>
              <p className="text-secondary">{t("space.free")}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}

function SpaceLevel({ level: l }: { level: "full" | "near" | null }): ReactNode {
  if (l === null) return null;
  return (
    <div role="alert" className="rounded-md border border-border bg-surface px-4 py-3">
      <p>{t(`space.${l}`)}</p>
      <p className="text-secondary">{t("space.safe")}</p>
    </div>
  );
}

/** On the home page, only when the space is almost full or full. */
export function SpaceNotice(): ReactNode {
  const provider = useDataProvider();
  const space = useResource(provider === null ? null : "space-notice", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    try {
      return await provider.getStorageOverview();
    } catch (cause) {
      // The stations' list on the same page and the account page show this failure to the user.
      console.warn("space not read", cause);
      return null;
    }
  });
  if (space.status !== "ready" || space.data === null) return null;
  const l = level(space.data.bytes, space.data.limitBytes, null);
  if (l === null) return null;
  return (
    <div className="space-y-2">
      <SpaceLevel level={l} />
      <Link className="underline" href="/app/account#space">
        {t("space.manage")}
      </Link>
    </div>
  );
}

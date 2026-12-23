"use client";

/**
 * Device-type catalogue (spec 0098 FR10): every type the user may read, with status, labels and
 * open reports, searchable and filtered by status.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import type { v2 } from "@muonhub/shared";
import { openReports } from "@muonhub/byod";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { useAuth } from "@/features/auth/AuthProvider";
import { t, type MessageKey } from "@/i18n/t";

const STATUSES: readonly v2.DeviceTypeStatus[] = [
  "builtin",
  "verified",
  "review",
  "community",
  "draft",
];

export const statusKey = (s: v2.DeviceTypeStatus): MessageKey => `catalogue.status.${s}`;
export const labelKey = (l: v2.DeviceTypeLabel): MessageKey => `catalogue.label.${l}`;

/** A small labelled chip. */
export function Chip(props: { children: ReactNode; tone?: "warn" | undefined }): ReactNode {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-sm ${props.tone === "warn" ? "border-[var(--color-warning)] text-[var(--color-warning)]" : "border-border text-secondary"}`}
    >
      {props.children}
    </span>
  );
}

interface Row {
  readonly type: v2.DeviceType;
  readonly reports: number;
}

export function CataloguePage(): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<v2.DeviceTypeStatus | "all">("all");
  const rows = useResource<Row[]>(
    provider === null ? null : `catalogue:${user?.uid ?? ""}`,
    async () => {
      if (provider === null) throw new Error("no provider");
      const types = (await provider.listDeviceTypes()).items;
      // Open reports only of the visitor's own types: who else sees them cannot act on them, and
      // each thread is one more query.
      return Promise.all(
        types.map(async (type): Promise<Row> => {
          if (user === null || type.authorUid !== user.uid) return { type, reports: 0 };
          try {
            return {
              type,
              reports: openReports((await provider.listDeviceTypeFeedback(type.id)).items),
            };
          } catch {
            return { type, reports: 0 };
          }
        }),
      );
    },
  );

  const q = search.trim().toLowerCase();
  const shown =
    rows.status === "ready"
      ? rows.data
          .filter((r) => status === "all" || r.type.status === status)
          .filter((r) => q === "" || `${r.type.name} ${r.type.id}`.toLowerCase().includes(q))
          .sort(
            (a, b) =>
              STATUSES.indexOf(a.type.status) - STATUSES.indexOf(b.type.status) ||
              a.type.name.localeCompare(b.type.name),
          )
      : [];

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">{t("catalogue.title")}</h1>
        <p className="text-secondary">{t("catalogue.lead")}</p>
        <Link
          className="inline-block rounded-md border border-accent px-3 py-1.5 text-accent"
          href="/app/device-types/new"
        >
          {t("catalogue.new")}
        </Link>
      </div>
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex flex-col gap-1">
          {t("catalogue.search")}
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-md border border-border bg-surface px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("catalogue.statusFilter")}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as v2.DeviceTypeStatus | "all")}
            className="rounded-md border border-border bg-surface px-2 py-1"
          >
            <option value="all">{t("catalogue.all")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(statusKey(s))}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {rows.status === "error" && <p role="alert">{rows.error}</p>}
      {rows.status === "ready" &&
        (shown.length === 0 ? (
          <p>{t("catalogue.empty")}</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {shown.map(({ type, reports }) => (
              <li key={type.id} className="rounded-md border border-border p-4">
                <Link
                  className="text-lg font-semibold underline"
                  href={`/app/device-types/type?id=${type.id}`}
                >
                  {type.name}
                </Link>
                <p className="font-mono text-sm text-secondary">{type.id}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Chip>{t(statusKey(type.status))}</Chip>
                  {(type.labels ?? []).map((l) => (
                    <Chip key={l} tone="warn">
                      {t(labelKey(l))}
                    </Chip>
                  ))}
                  {reports > 0 && (
                    <Chip tone="warn">{t("catalogue.openReports", { count: reports })}</Chip>
                  )}
                  {user !== null && type.authorUid === user.uid && (
                    <Chip>{t("catalogue.mine")}</Chip>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

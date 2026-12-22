"use client";

/**
 * The admin area (spec 0099 FR11). The page only shows itself to admins; the rules refuse every
 * admin read and write to anyone else regardless.
 */
import React, { type ReactNode } from "react";
import { v2 as dp } from "@muonhub/data-provider";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t } from "@/i18n/t";
import { UsageSection } from "./UsageSection";
import { FlagsSection } from "./FlagsSection";
import { CustodySection } from "./CustodySection";
import { SpaceLimitSection } from "./SpaceLimitSection";
import { AdminsSection, AnnouncementsSection, AuditSection, ReviewQueue } from "./sections";

const SECTIONS = [
  ["usage-title", "admin.usage.title"],
  ["space-admin-title", "admin.space.title"],
  ["custody-title", "admin.custody.title"],
  ["admins-title", "admin.admins.title"],
  ["audit-title", "admin.audit.title"],
  ["review-title", "admin.review.title"],
  ["ann-title", "admin.ann.title"],
  ["flags-title", "admin.flags.title"],
] as const;

export function AdminPage(): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const admin = useResource(provider !== null && user !== null ? user.uid : null, async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.amIAdmin();
  });
  if (admin.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (admin.status === "error") return <p role="alert">{admin.error}</p>;
  if (!admin.data) return <p role="alert">{t("admin.notAllowed")}</p>;
  return (
    <div className="space-y-10">
      <h1 className="text-4xl font-semibold">{t("admin.title")}</h1>
      <nav aria-label={t("admin.sections")}>
        <ul className="flex flex-wrap gap-4">
          {SECTIONS.map(([id, key]) => (
            <li key={id}>
              <a className="underline" href={`#${id}`}>
                {t(key)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <UsageSection />
      <SpaceLimitSection />
      <CustodySection />
      <AdminsSection />
      <AuditSection />
      <ReviewQueue />
      <AnnouncementsSection />
      <FlagsSection />
    </div>
  );
}

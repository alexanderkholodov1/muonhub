import type { Metadata } from "next";
import React, { type ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { LivePage } from "@/features/live/LivePage";
import { t } from "@/i18n/t";

export const metadata: Metadata = { title: t("livePage.title") };

/** `/live` (spec 0094 FR2). */
export default function Page(): ReactNode {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-6 py-12">
        <LivePage />
      </main>
      <SiteFooter />
    </>
  );
}

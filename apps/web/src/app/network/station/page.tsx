import React, { Suspense, type ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { PublicStationPage } from "@/features/network/PublicStationPage";
import { t } from "@/i18n/t";

export default function Page(): ReactNode {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-6 py-12">
        <Suspense fallback={<p role="status">{t("state.loading")}</p>}>
          <PublicStationPage />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

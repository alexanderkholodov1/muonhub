"use client";

import React, { Suspense, type ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { ExternalPage } from "@/features/external/ExternalPage";
import { t } from "@/i18n/t";

export default function Page(): ReactNode {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={<p role="status">{t("state.loading")}</p>}>
          <RequireAuth>
            <ExternalPage />
          </RequireAuth>
        </Suspense>
      </main>
    </>
  );
}

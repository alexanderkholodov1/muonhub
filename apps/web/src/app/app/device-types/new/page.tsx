"use client";

import React, { Suspense, type ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { TerminalPage } from "@/features/catalogue/TerminalPage";
import { t } from "@/i18n/t";

export default function Page(): ReactNode {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={<p role="status">{t("state.loading")}</p>}>
          <RequireAuth>
            <TerminalPage />
          </RequireAuth>
        </Suspense>
      </main>
    </>
  );
}

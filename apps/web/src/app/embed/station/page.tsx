import React, { Suspense, type ReactNode } from "react";
import { EmbedStation } from "@/features/lab/EmbedStation";
import { t } from "@/i18n/t";

export default function Page(): ReactNode {
  return (
    <main id="main" className="p-4">
      <Suspense fallback={<p role="status">{t("state.loading")}</p>}>
        <EmbedStation />
      </Suspense>
    </main>
  );
}

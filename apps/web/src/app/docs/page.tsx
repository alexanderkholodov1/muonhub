import type { Metadata } from "next";
import React, { type ReactNode } from "react";
import { DocsPage } from "@/features/info/pages";
import { t } from "@/i18n/t";

export const metadata: Metadata = { title: t("nav.docs") };

/** `/docs` (spec 0094 FR5). */
export default function Page(): ReactNode {
  return <DocsPage />;
}

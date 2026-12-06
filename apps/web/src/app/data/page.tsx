import type { Metadata } from "next";
import React, { type ReactNode } from "react";
import { DataPage } from "@/features/info/pages";
import { t } from "@/i18n/t";

export const metadata: Metadata = { title: t("nav.data") };

/** `/data` (spec 0093), in the public site's style; it renders its own header and footer. */
export default function Page(): ReactNode {
  return <DataPage />;
}

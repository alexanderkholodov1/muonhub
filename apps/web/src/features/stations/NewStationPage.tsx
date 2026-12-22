"use client";

import React from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { StationForm } from "@/features/stations/StationForm";
import { t } from "@/i18n/t";

export function NewStationPage(): ReactNode {
  const experiment = useSearchParams().get("kind") === "experiment";
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-4xl font-semibold">
          {t(experiment ? "experiment.newTitle" : "station.newTitle")}
        </h1>
        <Link className="underline" href="/app">
          {t("station.backHome")}
        </Link>
      </div>
      {experiment && <p className="max-w-3xl text-secondary">{t("experiment.newLead")}</p>}
      <StationForm mode="create" experiment={experiment} />
    </div>
  );
}

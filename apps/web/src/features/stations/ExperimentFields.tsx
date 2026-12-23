"use client";

/** The fields that make a place an experiment (spec 0110), inside the station form. */
import React, { type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { readExperiment as readExperimentText } from "@muonhub/app-core/stations/experiment";
import { t } from "@/i18n/t";
import { Field } from "./form-fields";

const area = "block w-full rounded-md border border-border bg-surface px-4 py-2";

const localInput = (ms: number | undefined): string => {
  if (ms === undefined) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** The experiment in the form, or the message of what is wrong with it. */
export function readExperiment(data: FormData): v2.Experiment | string {
  const text = (name: string): string => String(data.get(name) ?? "");
  const read = readExperimentText({
    description: text("description"),
    startedAt: text("startedAt"),
    endedAt: text("endedAt"),
    route: text("route"),
  });
  if ("experiment" in read) return read.experiment;
  return read.problem === "routeInvalid"
    ? t("experiment.routeInvalid", { line: read.line })
    : t(`experiment.${read.problem}`);
}

export function ExperimentFields({ initial }: { initial: v2.Experiment | undefined }): ReactNode {
  return (
    <>
      <div className="space-y-2">
        <label className="block" htmlFor="experiment-description">
          {t("experiment.field.description")}
        </label>
        <textarea
          id="experiment-description"
          name="description"
          rows={5}
          maxLength={4000}
          required
          defaultValue={initial?.description}
          className={area}
        />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Field
          id="experiment-start"
          name="startedAt"
          type="datetime-local"
          label={t("experiment.field.startedAt")}
          defaultValue={localInput(initial?.startedAt)}
        />
        <Field
          id="experiment-end"
          name="endedAt"
          type="datetime-local"
          label={t("experiment.field.endedAt")}
          defaultValue={localInput(initial?.endedAt)}
        />
      </div>
      <div className="space-y-2">
        <label className="block" htmlFor="experiment-route">
          {t("experiment.field.route")}
        </label>
        <textarea
          id="experiment-route"
          name="route"
          rows={4}
          aria-describedby="experiment-route-help"
          defaultValue={initial?.route
            ?.map((p) => `${String(p.lat)}, ${String(p.lon)}, ${String(p.altitudeM)}`)
            .join("\n")}
          className={`${area} font-mono text-sm`}
        />
        <p id="experiment-route-help" className="text-secondary">
          {t("experiment.field.routeHelp")}
        </p>
      </div>
    </>
  );
}

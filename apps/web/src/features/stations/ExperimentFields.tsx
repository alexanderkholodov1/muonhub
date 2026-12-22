"use client";

/** The fields that make a place an experiment (spec 0110), inside the station form. */
import React, { type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { t } from "@/i18n/t";
import { Field } from "./form-fields";

const area = "block w-full rounded-md border border-border bg-surface px-4 py-2";

const localInput = (ms: number | undefined): string => {
  if (ms === undefined) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const time = (value: FormDataEntryValue | null): number | undefined => {
  const ms = Date.parse(String(value ?? ""));
  return Number.isNaN(ms) ? undefined : ms;
};

/** The experiment in the form, or the message of what is wrong with it. */
export function readExperiment(data: FormData): v2.Experiment | string {
  const startedAt = time(data.get("startedAt"));
  const endedAt = time(data.get("endedAt"));
  if (startedAt !== undefined && endedAt !== undefined && endedAt < startedAt)
    return t("experiment.endBeforeStart");
  const lines = String(data.get("route") ?? "").split(/\r?\n/);
  const route: NonNullable<v2.Experiment["route"]> = [];
  for (const [i, line] of lines.entries()) {
    if (line.trim() === "") continue;
    const cells = line.split(",").map((c) => c.trim());
    const [lat, lon, altitudeM] = cells.map(Number);
    if (
      cells.length !== 3 ||
      cells.includes("") ||
      lat === undefined ||
      lon === undefined ||
      altitudeM === undefined ||
      !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && altitudeM >= -500 && altitudeM <= 20_000)
    )
      return t("experiment.routeInvalid", { line: i + 1 });
    route.push({ lat, lon, altitudeM });
  }
  if (route.length === 1 || route.length > 100) return t("experiment.routeCount");
  return {
    description: String(data.get("description") ?? "").trim(),
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(endedAt === undefined ? {} : { endedAt }),
    ...(route.length === 0 ? {} : { route }),
  };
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

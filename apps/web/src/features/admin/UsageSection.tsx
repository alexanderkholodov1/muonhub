"use client";

/** Usage and quota monitor (spec 0099 FR2–FR5): status and runway from readings; add a reading. */
import React, { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import type { v2 } from "@muonhub/shared";
import { v2 as dp } from "@muonhub/data-provider";
import {
  DAY_MS,
  DEFAULT_MINUTE_RECORD_BYTES,
  expectedRtdbGrowth,
  limitOf,
  overallStatus,
  RESOURCE_IDS,
  summarize,
  type Usage,
} from "@muonhub/operations";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t, type MessageKey } from "@/i18n/t";
import {
  formatBytes,
  formatFigure,
  formatPercent,
  fromUtcInput,
  parseFigure,
  toReadings,
  toUtcInput,
} from "@muonhub/app-core/admin/usage";

/** Readings older than this are not loaded (the trend uses 30 days; the rest is context). */
const LOOKBACK_MS = 60 * DAY_MS;

const resourceLabel = (id: string): string => t(`admin.resource.${id}` as MessageKey);
const statusLabel = (s: string): string => t(`admin.status.${s}` as MessageKey);

function outlook(u: Usage): string {
  if (u.kind === "store") {
    if (u.daysToLimit === 0) return t("admin.usage.reached");
    if (u.growthPerDay === null) return t("admin.usage.oneReading");
    if (u.daysToLimit === null) return t("admin.usage.notGrowing", { n: u.trend.readings });
    return t("admin.usage.daysLeft", {
      days: Math.floor(u.daysToLimit),
      rate: formatFigure(u.resource, u.growthPerDay),
      n: u.trend.readings,
    });
  }
  if (!u.current) return t("admin.usage.stale");
  if (u.period !== "month") return t("admin.usage.current");
  if (u.projected === null || u.projectedStatus === null) return t("admin.usage.tooEarly");
  return t("admin.usage.projected", {
    value: formatFigure(u.resource, u.projected),
    status: statusLabel(u.projectedStatus),
  });
}

export function UsageSection(): ReactNode {
  const provider = useDataProvider();
  const [nowMs] = useState(() => Date.now());
  const readings = useResource(provider === null ? null : "usage", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.listUsageReadings(nowMs - LOOKBACK_MS);
  });
  const [streams, setStreams] = useState(1);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function add(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (provider === null) return;
    const user = provider.currentUser();
    if (user === null) return;
    const form = new FormData(event.currentTarget);
    const values: Partial<Record<v2.UsageResource, number>> = {};
    for (const id of RESOURCE_IDS) {
      const v = parseFigure(String(form.get(id) ?? ""));
      if (v === undefined) continue;
      if (!Number.isFinite(v)) {
        setMessage({
          ok: false,
          text: t("admin.usage.badFigure", { resource: resourceLabel(id) }),
        });
        return;
      }
      values[id] = v;
    }
    if (Object.keys(values).length === 0) {
      setMessage({ ok: false, text: t("admin.usage.needOne") });
      return;
    }
    const note = String(form.get("note") ?? "").trim();
    const takenAt = fromUtcInput(String(form.get("takenAt") ?? ""));
    setSaving(true);
    setMessage(null);
    try {
      await provider.addUsageReading({
        schemaVersion: 2,
        id: dp.newOperationsId(),
        takenAt: Number.isFinite(takenAt) ? takenAt : Date.now(),
        source: "console",
        recordedBy: user.uid,
        values,
        ...(note === "" ? {} : { note }),
      });
      setMessage({ ok: true, text: t("admin.usage.added") });
      event.currentTarget?.reset();
      readings.reload();
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  const usages =
    readings.status === "ready" ? summarize(toReadings(readings.data.items), nowMs) : [];
  const overall = overallStatus(usages);
  const load = expectedRtdbGrowth(Math.max(0, Math.floor(streams)));

  return (
    <section aria-labelledby="usage-title" className="space-y-4">
      <h2 id="usage-title" className="text-2xl font-semibold">
        {t("admin.usage.title")}
      </h2>
      <p className="text-secondary">{t("admin.usage.lead")}</p>
      {readings.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {readings.status === "error" && <p role="alert">{readings.error}</p>}
      {readings.status === "ready" && readings.data.quarantine.count > 0 && (
        <p role="alert">{t("admin.invalid", { count: readings.data.quarantine.count })}</p>
      )}
      {readings.status === "ready" && usages.length === 0 && <p>{t("admin.usage.none")}</p>}
      {overall !== null && (
        <p data-testid="usage-overall" className="font-semibold">
          {t("admin.usage.overall", { status: statusLabel(overall) })}
        </p>
      )}
      {usages.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th scope="col">{t("admin.usage.resource")}</th>
                <th scope="col">{t("admin.usage.latest")}</th>
                <th scope="col">{t("admin.usage.limit")}</th>
                <th scope="col">{t("admin.usage.used")}</th>
                <th scope="col">{t("admin.usage.status")}</th>
                <th scope="col">{t("admin.usage.outlook")}</th>
              </tr>
            </thead>
            <tbody>
              {usages.map((u) => (
                <tr key={u.resource} data-testid={`usage-${u.resource}`}>
                  <th scope="row" className="font-normal">
                    {resourceLabel(u.resource)}
                  </th>
                  <td>
                    {formatFigure(u.resource, u.latest.v)}{" "}
                    <span className="text-secondary">
                      {toUtcInput(u.latest.t).replace("T", " ")}
                    </span>
                  </td>
                  <td>{formatFigure(u.resource, u.limit)}</td>
                  <td>{formatPercent(u.fraction)}</td>
                  <td>{statusLabel(u.status)}</td>
                  <td>{outlook(u)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xl font-semibold">{t("admin.usage.expectedTitle")}</h3>
        <label className="block max-w-xs space-y-1">
          <span>{t("admin.usage.activeStreams")}</span>
          <input
            type="number"
            min={0}
            step={1}
            value={streams}
            onChange={(e) => setStreams(Number(e.target.value))}
            className="block w-full rounded-md border border-border bg-surface px-3 py-2"
          />
        </label>
        <p>
          {t("admin.usage.expected", {
            bytes: DEFAULT_MINUTE_RECORD_BYTES,
            perDay: formatBytes(load.bytesPerDay),
            perYear: formatBytes(load.bytesPerYear),
          })}
        </p>
      </div>

      <form className="space-y-3" onSubmit={(e) => void add(e)} aria-labelledby="usage-add">
        <h3 id="usage-add" className="text-xl font-semibold">
          {t("admin.usage.addTitle")}
        </h3>
        <label className="block max-w-xs space-y-1">
          <span>{t("admin.usage.takenAt")}</span>
          <input
            type="datetime-local"
            name="takenAt"
            defaultValue={toUtcInput(nowMs)}
            className="block w-full rounded-md border border-border bg-surface px-3 py-2"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {RESOURCE_IDS.map((id) => (
            <label key={id} className="block space-y-1">
              <span>
                {resourceLabel(id)}{" "}
                <span className="text-secondary">
                  {t(limitOf(id).unit === "bytes" ? "admin.unit.bytes" : "admin.unit.count")}
                </span>
              </span>
              <input
                name={id}
                inputMode="decimal"
                className="block w-full rounded-md border border-border bg-surface px-3 py-2"
              />
            </label>
          ))}
        </div>
        <label className="block space-y-1">
          <span>{t("admin.usage.note")}</span>
          <input
            name="note"
            maxLength={200}
            className="block w-full rounded-md border border-border bg-surface px-3 py-2"
          />
        </label>
        <Button type="submit" disabled={saving}>
          {t("admin.usage.add")}
        </Button>
        {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
      </form>
    </section>
  );
}

"use client";

/**
 * Calibration manager of a device (spec 0095 FR18; B-M3-06): the versions (append-only), a draft
 * of the next version with per-parameter value, unit, uncertainty, source and lock, and proposals
 * from the routines (noise threshold and MPV from the hourly histograms, β and P₀ from hourly
 * points). Routines only propose: the user accepts or edits, and a locked parameter is never
 * changed by a proposal. Saving appends a new version with its validity start.
 */
import React, { useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import {
  mergeProposals,
  proposeBeta,
  proposeMpv,
  proposeNoiseThreshold,
  type CalibrationProposal,
  type ParameterProposal,
  type StoredParameter,
} from "@muonhub/physics";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t, type MessageKey } from "@/i18n/t";
import { useAuth } from "@/features/auth/AuthProvider";
import {
  hourlyPoints,
  latestCalibration,
  mergeHourHistograms,
  nextCalibrationVersion,
  toStored,
} from "@muonhub/app-core/science/calibration-helpers";
import { DAY_MS, HOUR_MS, histogramBinning, readHourEntries } from "@muonhub/app-core/science/data";

function paramLine(
  name: string,
  value: number | string,
  uncertainty: number | string | undefined,
  unit: string,
): string {
  return uncertainty === undefined
    ? t("science.cal.paramLine", { name, value, unit })
    : t("science.cal.paramLineSigma", { name, value, sigma: uncertainty, unit });
}

const ORIGINS = ["default", "automatic", "manual", "imported"] as const;

const localInput = (ms: number): string => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

export function CalibrationManager(props: {
  device: v2.Device;
  streamIds: readonly string[];
  canEdit: boolean;
}): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const cals = useResource(provider === null ? null : `cal:${props.device.id}`, async () => {
    if (provider === null) throw new Error("no provider");
    return (await provider.listCalibrations(props.device.id)).items;
  });
  const [draft, setDraft] = useState<Record<string, StoredParameter> | null>(null);
  const [validFrom, setValidFrom] = useState(() => localInput(Date.now()));
  const [note, setNote] = useState("");
  const [days, setDays] = useState(30);
  const [proposals, setProposals] = useState<CalibrationProposal[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");

  if (cals.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (cals.status === "error") return <p role="alert">{cals.error}</p>;
  const list = cals.data;
  const current = draft ?? toStored(latestCalibration(list)?.parameters ?? {});
  const setParam = (name: string, patch: Partial<StoredParameter>): void =>
    setDraft({ ...current, [name]: { ...(current[name] as StoredParameter), ...patch } });

  async function propose(): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setMsg(null);
    try {
      const toTs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const fromTs = toTs - days * DAY_MS;
      const perStream = await Promise.all(
        props.streamIds.map((id) => readHourEntries(provider, id, fromTs, toTs)),
      );
      // One stream at a time: hours of two places or setups fitted together give a false β.
      const hours = perStream.reduce((a, b) => (b.length > a.length ? b : a), []);
      const binning = await histogramBinning(provider, props.device);
      const out: CalibrationProposal[] = [];
      if (binning !== undefined) {
        const h = mergeHourHistograms(hours, binning.edges, binning.unit);
        out.push(proposeNoiseThreshold(h), proposeMpv(h));
      }
      out.push(proposeBeta(hourlyPoints(hours)));
      setProposals(out);
      if (hours.length === 0) setMsg(t("science.cal.noHours"));
      else if (perStream.filter((h) => h.length > 0).length > 1) setMsg(t("science.cal.oneStream"));
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function accept(p: ParameterProposal): void {
    const m = mergeProposals(current, [p]);
    setDraft({ ...m.parameters });
    setMsg(m.refusedLocked.length > 0 ? t("science.cal.locked", { name: p.name }) : null);
  }

  async function save(): Promise<void> {
    if (provider === null || user === null) return;
    setBusy(true);
    setMsg(null);
    try {
      const vf = new Date(validFrom).getTime();
      if (!Number.isFinite(vf)) throw new Error(t("science.cal.badDate"));
      await provider.addCalibration({
        schemaVersion: 2,
        deviceId: props.device.id,
        version: nextCalibrationVersion(list),
        validFrom: vf,
        parameters: current,
        authorUid: user.uid,
        ...(note.trim() === "" ? {} : { note: note.trim() }),
        createdAt: Date.now(),
      });
      setDraft(null);
      setNote("");
      cals.reload();
      setMsg(t("science.cal.saved"));
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const control = "rounded-md border border-border bg-surface px-2 py-1";
  return (
    <section className="space-y-6 rounded-md border border-border bg-surface p-6">
      <h2 className="text-2xl font-semibold">{t("science.cal.title")}</h2>
      <p className="text-sm text-secondary">{t("science.cal.intro")}</p>

      <div>
        <h3 className="mb-2 text-lg font-medium">{t("science.cal.versions")}</h3>
        {list.length === 0 ? (
          <p className="text-secondary">{t("science.cal.none")}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-secondary">
                <th>{t("science.cal.version")}</th>
                <th>{t("science.cal.validFrom")}</th>
                <th>{t("science.cal.parameters")}</th>
                <th>{t("science.cal.note")}</th>
              </tr>
            </thead>
            <tbody>
              {[...list].reverse().map((c) => (
                <tr key={c.version} className="align-top">
                  <td className="font-mono">{c.version}</td>
                  <td className="font-mono">{new Date(c.validFrom).toISOString().slice(0, 16)}</td>
                  <td className="font-mono">
                    {Object.entries(c.parameters).map(([k, p]) => (
                      <div key={k}>
                        {paramLine(k, p.value, p.uncertainty, p.unit)}
                        {t("ui.separator")}
                        {p.origin}
                        {p.locked ? `${t("ui.separator")}${t("science.cal.lockedMark")}` : ""}
                      </div>
                    ))}
                  </td>
                  <td>{c.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-lg font-medium">{t("science.cal.proposals")}</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-sm">
            {t("science.cal.days")}
            <select
              className={control}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-md border border-border px-3 py-1.5"
            disabled={busy || props.streamIds.length === 0}
            onClick={() => void propose()}
          >
            {t("science.cal.run")}
          </button>
        </div>
        {proposals.map((p) => (
          <div key={p.routine} className="rounded border border-border p-3 text-sm">
            <p>
              <strong>{t(`science.cal.routine.${p.routine}` as MessageKey)}</strong>
              {`${t("ui.separator")}${p.status}${t("ui.separator")}${p.reason}`}
            </p>
            {p.proposals.map((q) => (
              <div key={q.name} className="mt-1 flex flex-wrap items-center gap-3 font-mono">
                <span>
                  {paramLine(q.name, q.value.toPrecision(5), q.uncertainty?.toPrecision(2), q.unit)}
                </span>
                {props.canEdit && (
                  <button
                    className="rounded border border-accent px-2 py-0.5 font-sans text-accent"
                    onClick={() => accept(q)}
                  >
                    {t("science.cal.accept")}
                  </button>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      {props.canEdit && (
        <div className="space-y-3">
          <h3 className="text-lg font-medium">
            {t("science.cal.draft", { version: nextCalibrationVersion(list) })}
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-secondary">
                <th>{t("science.cal.name")}</th>
                <th>{t("science.cal.value")}</th>
                <th>{t("science.cal.unit")}</th>
                <th>{t("science.cal.uncertainty")}</th>
                <th>{t("science.cal.source")}</th>
                <th>{t("science.cal.lock")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {Object.entries(current).map(([name, p]) => (
                <tr key={name}>
                  <td className="font-mono">{name}</td>
                  <td>
                    <input
                      className={`${control} w-28`}
                      type="number"
                      aria-label={`${name} value`}
                      value={p.value}
                      onChange={(e) =>
                        setParam(name, { value: Number(e.target.value), origin: "manual" })
                      }
                    />
                  </td>
                  <td>
                    <input
                      className={`${control} w-20`}
                      aria-label={`${name} unit`}
                      value={p.unit}
                      onChange={(e) => setParam(name, { unit: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className={`${control} w-24`}
                      type="number"
                      aria-label={`${name} uncertainty`}
                      value={p.uncertainty ?? ""}
                      onChange={(e) => {
                        const { uncertainty: _drop, ...rest } = p;
                        void _drop;
                        setDraft({
                          ...current,
                          [name]:
                            e.target.value === ""
                              ? rest
                              : { ...rest, uncertainty: Number(e.target.value) },
                        });
                      }}
                    />
                  </td>
                  <td>
                    <select
                      className={control}
                      aria-label={`${name} source`}
                      value={p.origin}
                      onChange={(e) =>
                        setParam(name, { origin: e.target.value as StoredParameter["origin"] })
                      }
                    >
                      {ORIGINS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${name} lock`}
                      checked={p.locked}
                      onChange={(e) => setParam(name, { locked: e.target.checked })}
                    />
                  </td>
                  <td>
                    <button
                      className="text-secondary underline"
                      disabled={p.locked}
                      onClick={() => {
                        const next = { ...current };
                        delete next[name];
                        setDraft(next);
                      }}
                    >
                      {t("science.cal.remove")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-sm">
              {t("science.cal.newParam")}
              <input
                className={control}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <button
              className="rounded-md border border-border px-3 py-1.5"
              disabled={!/^[A-Za-z][A-Za-z0-9]*$/.test(newName) || current[newName] !== undefined}
              onClick={() => {
                setDraft({
                  ...current,
                  [newName]: { value: 0, unit: "-", origin: "manual", locked: false },
                });
                setNewName("");
              }}
            >
              {t("science.cal.add")}
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-sm">
              {t("science.cal.validFrom")}
              <input
                className={control}
                type="datetime-local"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </label>
            <label className="flex flex-col text-sm">
              {t("science.cal.note")}
              <input
                className={`${control} w-72`}
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <button
              className="rounded-md border border-accent px-3 py-1.5 text-accent"
              disabled={busy || Object.keys(current).length === 0}
              onClick={() => void save()}
            >
              {t("science.cal.save")}
            </button>
          </div>
        </div>
      )}
      {msg !== null && <p role="status">{msg}</p>}
    </section>
  );
}

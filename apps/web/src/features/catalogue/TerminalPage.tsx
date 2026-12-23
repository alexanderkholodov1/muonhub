"use client";

/**
 * The configuration terminal (spec 0098 FR2–FR4, FR10): sample lines → detected format → proposed
 * meaning of every column, which the person confirms or changes → a draft checked with the agent's
 * own parser → saved as a draft, then published to the community when the check has no problems.
 */
import React, { useState, type ChangeEvent, type ReactNode } from "react";
import Link from "next/link";
import { v2 } from "@muonhub/shared";
import {
  buildDraft,
  detectFormat,
  proposeMappings,
  validateAgainstSample,
  type ColumnStat,
  type Detection,
  type SampleValidation,
} from "@muonhub/byod";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useAuth } from "@/features/auth/AuthProvider";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";

const QUANTITIES = v2.CanonicalQuantitySchema.options;
const UNITS = v2.QuantityUnitSchema.options;
const input = "rounded-md border border-border bg-surface px-2 py-1";

interface Row {
  readonly column: ColumnStat;
  readonly field: v2.FieldMapping;
  readonly reason: string;
}

/** Every column with its proposal, or `ignored` when nothing was proposed. */
export function rowsOf(detection: Detection): Row[] {
  const proposals = proposeMappings(detection.columns);
  return detection.columns.map((column) => {
    const p = proposals.find((x) => x.field.source === column.source);
    return {
      column,
      field: p?.field ?? { source: column.source, quantity: "ignored", unit: "none" },
      reason: p?.reason ?? "",
    };
  });
}

function ValuesCell(props: { c: ColumnStat }): ReactNode {
  const { c } = props;
  if (!c.numeric) return <>{t("terminal.values.text")}</>;
  const parts = [t("terminal.values.range", { min: c.min ?? "", max: c.max ?? "" })];
  if (c.constant) parts.push(t("terminal.values.constant"));
  else if (c.monotonic) parts.push(t("terminal.values.monotonic"));
  return <>{parts.join(" · ")}</>;
}

export function TerminalPage(): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [sample, setSample] = useState("");
  const [detection, setDetection] = useState<Detection | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [baud, setBaud] = useState(9600);
  const [draft, setDraft] = useState<v2.DeviceType | null>(null);
  const [check, setCheck] = useState<SampleValidation | null>(null);
  const [saved, setSaved] = useState<"draft" | "community" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lines = (): string[] => sample.split(/\r?\n/).filter((l) => l.trim() !== "");

  const detect = (): void => {
    const d = detectFormat(lines());
    setDetection(d);
    setRows(rowsOf(d));
    setDraft(null);
    setCheck(null);
    setSaved(null);
  };

  const loadFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (file === undefined) return;
    void file.text().then((text) => setSample(text.split(/\r?\n/).slice(0, 500).join("\n")));
  };

  const setField = (i: number, patch: Partial<v2.FieldMapping>): void => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, field: { ...r.field, ...patch } } : r)));
    setDraft(null);
    setCheck(null);
  };

  const runCheck = (): void => {
    if (detection === null || user === null) return;
    setError(null);
    try {
      const type = buildDraft({
        id: id.trim(),
        name: name.trim(),
        authorUid: user.uid,
        detection,
        fields: rows.map((r) => r.field).filter((f) => f.quantity !== "ignored"),
        baud,
        now: Date.now(),
      });
      setDraft(type);
      setCheck(validateAgainstSample(type, lines()));
    } catch (e) {
      setDraft(null);
      setCheck(null);
      setError(errorMessage(e));
    }
  };

  const save = async (status: "draft" | "community"): Promise<void> => {
    if (provider === null || draft === null) return;
    setBusy(true);
    setError(null);
    try {
      if (saved === null) await provider.publishDeviceType(draft);
      if (status === "community")
        await provider.setDeviceTypeStatus(draft.id, draft.version, "community");
      setSaved(status);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link className="underline" href="/app/device-types">
          {t("catalogue.title")}
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{t("terminal.title")}</h1>
        <p className="text-secondary">{t("terminal.lead")}</p>
      </div>

      <section className="space-y-3">
        <label className="flex flex-col gap-1">
          {t("terminal.sample")}
          <textarea
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            rows={10}
            spellCheck={false}
            className={`${input} font-mono text-sm`}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("terminal.file")}
          <input type="file" accept=".txt,.csv,.log,.dat,text/plain" onChange={loadFile} />
        </label>
        <button
          type="button"
          onClick={detect}
          disabled={sample.trim() === ""}
          className="rounded-md border border-accent px-3 py-1.5 text-accent"
        >
          {t("terminal.detect")}
        </button>
      </section>

      {detection !== null && (
        <section className="space-y-4">
          <p role="status">
            {t("terminal.detected", {
              kind: detection.kind,
              columns: detection.columns.length,
              lines: detection.dataLines.length,
              headers: detection.headerLines.length,
            })}
          </p>
          {detection.offShape > 0 && <p>{t("terminal.offShape", { count: detection.offShape })}</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-secondary">
                  <th className="py-1 pr-3">{t("terminal.column")}</th>
                  <th className="pr-3">{t("terminal.name")}</th>
                  <th className="pr-3">{t("terminal.values")}</th>
                  <th className="pr-3">{t("catalogue.type.quantity")}</th>
                  <th className="pr-3">{t("catalogue.type.unit")}</th>
                  <th>{t("terminal.reason")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={String(r.column.source)} className="border-t border-border">
                    <td className="py-1 pr-3 font-mono">{String(r.column.source)}</td>
                    <td className="pr-3 font-mono">{r.column.name ?? ""}</td>
                    <td className="pr-3 text-sm">
                      <ValuesCell c={r.column} />
                    </td>
                    <td className="pr-3">
                      <select
                        aria-label={`${t("catalogue.type.quantity")} ${String(r.column.source)}`}
                        value={r.field.quantity}
                        onChange={(e) =>
                          setField(i, { quantity: e.target.value as v2.FieldMapping["quantity"] })
                        }
                        className={input}
                      >
                        {QUANTITIES.map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="pr-3">
                      <select
                        aria-label={`${t("catalogue.type.unit")} ${String(r.column.source)}`}
                        value={r.field.unit}
                        onChange={(e) =>
                          setField(i, { unit: e.target.value as v2.FieldMapping["unit"] })
                        }
                        className={input}
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="text-sm text-secondary">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              {t("terminal.id")}
              <input
                value={id}
                onChange={(e) => setId(e.target.value)}
                pattern="[A-Za-z0-9]+"
                className={`${input} font-mono`}
              />
            </label>
            <label className="flex flex-col gap-1">
              {t("terminal.typeName")}
              <input value={name} onChange={(e) => setName(e.target.value)} className={input} />
            </label>
            <label className="flex flex-col gap-1">
              {t("terminal.baud")}
              <input
                type="number"
                min={1}
                value={baud}
                onChange={(e) => setBaud(Number(e.target.value))}
                className={`${input} w-28`}
              />
            </label>
            <button
              type="button"
              onClick={runCheck}
              disabled={id.trim() === "" || name.trim() === ""}
              className="rounded-md border border-accent px-3 py-1.5 text-accent"
            >
              {t("terminal.check")}
            </button>
          </div>
        </section>
      )}

      {check !== null && draft !== null && (
        <section className="space-y-3" aria-labelledby="check">
          <h2 id="check" className="text-xl font-semibold">
            {t("terminal.result")}
          </h2>
          <p>
            {t("terminal.parsed", {
              events: check.events,
              data: check.events + check.malformed.length,
              percent: Math.round(check.parsedFraction * 100),
            })}
          </p>
          {check.problems.length === 0 ? (
            <p>{t("terminal.ok")}</p>
          ) : (
            <div>
              <p className="font-semibold">{t("terminal.problems")}</p>
              <ul className="list-disc pl-6">
                {check.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {check.malformed.length > 0 && (
            <details>
              <summary>{t("terminal.malformed")}</summary>
              <ul className="font-mono text-sm">
                {check.malformed.slice(0, 20).map((m) => (
                  <li key={m.line}>
                    {t("terminal.malformedLine", { line: m.line, text: m.text, reason: m.reason })}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy || saved !== null}
              onClick={() => void save("draft")}
              className="rounded-md border border-border px-3 py-1.5"
            >
              {t("terminal.save")}
            </button>
            <button
              type="button"
              disabled={busy || saved === "community" || check.problems.length > 0}
              onClick={() => void save("community")}
              className="rounded-md border border-accent px-3 py-1.5 text-accent"
            >
              {t("catalogue.action.community")}
            </button>
          </div>
          {saved !== null && (
            <p role="status">
              {t(saved === "draft" ? "terminal.saved" : "catalogue.status.community")}{" "}
              <Link className="underline" href={`/app/device-types/type?id=${draft.id}`}>
                {t("terminal.open")}
              </Link>
            </p>
          )}
        </section>
      )}
      {error !== null && <p role="alert">{error}</p>}
    </div>
  );
}

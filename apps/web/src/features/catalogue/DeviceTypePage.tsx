"use client";

/**
 * One device type (spec 0098 FR5–FR8): what it reads, the status moves the user may make, admin
 * labels, a copy as a new draft, and the feedback thread.
 */
import React, { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { v2 } from "@muonhub/shared";
import { allowedTransitions, type CatalogueActor } from "@muonhub/byod";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { useAuth } from "@/features/auth/AuthProvider";
import { errorMessage } from "@/lib/errors";
import { t, type MessageKey } from "@/i18n/t";
import { Chip, labelKey, statusKey } from "./CataloguePage";

const actionKey = (s: v2.DeviceTypeStatus): MessageKey =>
  `catalogue.action.${s as Exclude<v2.DeviceTypeStatus, "builtin">}`;

interface Loaded {
  readonly type: v2.DeviceType;
  readonly feedback: readonly v2.DeviceTypeFeedback[];
  readonly admin: boolean;
}

export function DeviceTypePage(): ReactNode {
  const id = useSearchParams().get("id");
  const provider = useDataProvider();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forked, setForked] = useState<string | null>(null);
  const data = useResource<Loaded | null>(
    provider === null || id === null ? null : `type:${id}`,
    async () => {
      if (provider === null || id === null) throw new Error("no provider");
      const type = await provider.getDeviceType(id);
      if (type === null) return null;
      const [feedback, admin] = await Promise.all([
        type.status === "builtin"
          ? Promise.resolve([])
          : provider.listDeviceTypeFeedback(id).then((r) => r.items),
        provider.amIAdmin(),
      ]);
      return { type, feedback, admin };
    },
  );

  if (id === null) return <p role="alert">{t("catalogue.type.missingId")}</p>;
  if (data.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (data.status === "error") return <p role="alert">{data.error}</p>;
  if (data.data === null) return <p role="alert">{t("error.notFound")}</p>;
  const { type, feedback, admin } = data.data;
  const actor: CatalogueActor = admin
    ? "admin"
    : user !== null && type.authorUid === user.uid
      ? "author"
      : "other";

  const act = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await run();
      data.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fork = (): Promise<void> =>
    act(async () => {
      if (provider === null || user === null) return;
      const newId = `${type.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 40)}${dp.newCatalogueId().slice(0, 6)}`;
      // Labels are an admin's judgement of the original; the copy starts without them.
      const rest: Partial<v2.DeviceType> = { ...type };
      delete rest.labels;
      await provider.publishDeviceType(
        v2.DeviceTypeSchema.parse({
          ...rest,
          id: newId,
          version: 1,
          status: "draft",
          authorUid: user.uid,
          forkedFrom: { id: type.id, version: type.version },
          createdAt: Date.now(),
        }),
      );
      setForked(newId);
    });

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link className="underline" href="/app/device-types">
          {t("catalogue.title")}
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{type.name}</h1>
        <p className="font-mono text-secondary">
          {t("catalogue.type.idVersion", { id: type.id, version: type.version })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Chip>{t(statusKey(type.status))}</Chip>
          {(type.labels ?? []).map((l) => (
            <Chip key={l} tone="warn">
              {t(labelKey(l))}
            </Chip>
          ))}
        </div>
        {type.forkedFrom !== undefined && (
          <p className="text-secondary">
            {t("catalogue.type.forkedFrom", {
              id: type.forkedFrom.id,
              version: type.forkedFrom.version,
            })}
          </p>
        )}
      </div>

      <Description type={type} />

      {user !== null && (
        <section className="space-y-3" aria-labelledby="actions">
          <h2 id="actions" className="text-xl font-semibold">
            {t("catalogue.actions")}
          </h2>
          <div className="flex flex-wrap gap-3">
            {allowedTransitions(type.status, actor).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                className="rounded-md border border-border px-3 py-1.5"
                onClick={() =>
                  void act(() => provider!.setDeviceTypeStatus(type.id, type.version, s))
                }
              >
                {t(actionKey(s))}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              className="rounded-md border border-border px-3 py-1.5"
              onClick={() => void fork()}
            >
              {t("catalogue.action.fork")}
            </button>
          </div>
          {admin && type.status !== "builtin" && (
            <fieldset className="flex flex-wrap gap-4">
              <legend className="mb-1">{t("catalogue.action.labels")}</legend>
              {v2.DeviceTypeLabelSchema.options.map((l) => {
                const on = (type.labels ?? []).includes(l);
                return (
                  <label key={l} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={busy}
                      onChange={() =>
                        void act(() =>
                          provider!.setDeviceTypeLabels(
                            type.id,
                            on
                              ? (type.labels ?? []).filter((x) => x !== l)
                              : [...(type.labels ?? []), l],
                          ),
                        )
                      }
                    />
                    {t(labelKey(l))}
                  </label>
                );
              })}
            </fieldset>
          )}
          {forked !== null && (
            <p role="status">
              {t("terminal.saved")}{" "}
              <Link className="underline" href={`/app/device-types/type?id=${forked}`}>
                {t("terminal.open")}
              </Link>
            </p>
          )}
          {error !== null && <p role="alert">{error}</p>}
        </section>
      )}

      {type.status !== "builtin" && (
        <Feedback
          type={type}
          items={feedback}
          canResolve={actor !== "other"}
          onChange={() => data.reload()}
        />
      )}
    </div>
  );
}

function Description(props: { type: v2.DeviceType }): ReactNode {
  const { type } = props;
  const rows: [MessageKey, string][] = [
    [
      "catalogue.type.parser",
      t("catalogue.type.parserValue", {
        kind: type.parser.kind,
        separator: type.parser.separator ?? "—",
      }),
    ],
    ["catalogue.type.time", type.timeSource.kind],
    ["catalogue.type.counter", type.counterSemantics],
    ["catalogue.type.deadTime", type.deadTimeSemantics.kind],
    ["terminal.baud", String(type.transport.baud)],
  ];
  return (
    <section className="space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-secondary">{t(k)}</dt>
            <dd className="font-mono">{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      <table className="w-full text-left">
        <caption className="text-left text-lg font-semibold">{t("catalogue.type.fields")}</caption>
        <thead>
          <tr className="text-secondary">
            <th className="py-1">{t("catalogue.type.source")}</th>
            <th>{t("catalogue.type.quantity")}</th>
            <th>{t("catalogue.type.unit")}</th>
            <th>{t("catalogue.type.note")}</th>
          </tr>
        </thead>
        <tbody>
          {type.parser.fields.map((f) => (
            <tr key={`${f.source}:${f.channel ?? ""}`} className="border-t border-border">
              <td className="py-1 font-mono">{String(f.source)}</td>
              <td>{f.quantity}</td>
              <td>{f.unit}</td>
              <td className="text-secondary">
                {f.unverified === true ? t("catalogue.type.unverified") : ""} {f.note ?? ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Feedback(props: {
  type: v2.DeviceType;
  items: readonly v2.DeviceTypeFeedback[];
  canResolve: boolean;
  onChange: () => void;
}): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (op: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await op();
      props.onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (provider === null || user === null) return;
    void run(async () => {
      await provider.addDeviceTypeFeedback({
        schemaVersion: 2,
        id: dp.newCatalogueId(),
        typeId: props.type.id,
        authorUid: user.uid,
        kind: data.get("kind") === "report" ? "report" : "comment",
        body: String(data.get("body") ?? "").trim(),
        resolved: false,
        createdAt: Date.now(),
      });
      form.reset();
    });
  };

  return (
    <section className="space-y-3" aria-labelledby="feedback">
      <h2 id="feedback" className="text-xl font-semibold">
        {t("catalogue.feedback")}
      </h2>
      <p className="text-secondary">{t("catalogue.feedback.note")}</p>
      {props.items.length === 0 ? (
        <p>{t("catalogue.feedback.empty")}</p>
      ) : (
        <ul className="space-y-2">
          {props.items.map((f) => (
            <li key={f.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm text-secondary">
                <Chip tone={f.kind === "report" && !f.resolved ? "warn" : undefined}>
                  {t(
                    f.kind === "report"
                      ? "catalogue.feedback.report"
                      : "catalogue.feedback.comment",
                  )}
                </Chip>
                {f.kind === "report" &&
                  t(f.resolved ? "catalogue.feedback.resolved" : "catalogue.feedback.open")}
                <time dateTime={new Date(f.createdAt).toISOString()}>
                  {new Date(f.createdAt).toISOString().slice(0, 16).replace("T", " ")}
                </time>
              </div>
              <p className="mt-1 whitespace-pre-wrap">{f.body}</p>
              {props.canResolve && f.kind === "report" && !f.resolved && (
                <button
                  type="button"
                  disabled={busy}
                  className="mt-2 rounded-md border border-border px-2 py-1 text-sm"
                  onClick={() =>
                    void run(() => provider!.resolveDeviceTypeFeedback(props.type.id, f.id))
                  }
                >
                  {t("catalogue.feedback.resolve")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {user !== null && (
        <form onSubmit={submit} className="space-y-2">
          <label className="flex flex-col gap-1">
            {t("catalogue.feedback.kind")}
            <select
              name="kind"
              className="w-fit rounded-md border border-border bg-surface px-2 py-1"
            >
              <option value="comment">{t("catalogue.feedback.comment")}</option>
              <option value="report">{t("catalogue.feedback.report")}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t("catalogue.feedback.body")}
            <textarea
              name="body"
              required
              maxLength={2000}
              rows={3}
              className="rounded-md border border-border bg-surface px-2 py-1"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-md border border-accent px-3 py-1.5 text-accent"
          >
            {t("catalogue.feedback.send")}
          </button>
        </form>
      )}
      {error !== null && <p role="alert">{error}</p>}
    </section>
  );
}

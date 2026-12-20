"use client";

/** Admin area sections (spec 0099 FR6–FR9): admins, audit log, review queue, announcements. */
import React, { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@muonhub/ui";
import { v2 } from "@muonhub/shared";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { fromUtcInput, toUtcInput } from "./usage";

const field = "block w-full rounded-md border border-border bg-surface px-3 py-2";
const when = (ms: number): string => toUtcInput(ms).replace("T", " ");

function useAction(): {
  busy: boolean;
  message: { ok: boolean; text: string } | null;
  run: (action: () => Promise<void>, ok?: string) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(action: () => Promise<void>, ok?: string): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (ok !== undefined) setMessage({ ok: true, text: ok });
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run };
}

function Feedback({ message }: { message: { ok: boolean; text: string } | null }): ReactNode {
  return message === null ? null : <p role={message.ok ? "status" : "alert"}>{message.text}</p>;
}

// ── Admins (FR6) ─────────────────────────────────────────────────────────────────────────────

export function AdminsSection(): ReactNode {
  const provider = useDataProvider();
  const me = provider?.currentUser()?.uid;
  const admins = useResource(provider === null ? null : "admins", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    const list = await provider.listAdmins();
    const named = await Promise.all(
      list.items.map(async (a) => ({
        ...a,
        name: (await provider.getPublicProfile(a.uid).catch(() => null))?.username ?? a.uid,
      })),
    );
    return { ...list, items: named.sort((a, b) => a.addedAt - b.addedAt) };
  });
  const { busy, message, run } = useAction();

  function add(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = event.currentTarget;
    const username = String(new FormData(form).get("username") ?? "")
      .trim()
      .toLowerCase();
    if (provider === null || username === "") return;
    void run(async () => {
      const uid = await provider.findUidByUsername(username);
      if (uid === null)
        throw new dp.DataProviderError("not-found", { message: t("admin.admins.unknown") });
      await provider.addAdmin(uid);
      form.reset();
      admins.reload();
    });
  }

  return (
    <section aria-labelledby="admins-title" className="space-y-3">
      <h2 id="admins-title" className="text-2xl font-semibold">
        {t("admin.admins.title")}
      </h2>
      {admins.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {admins.status === "error" && <p role="alert">{admins.error}</p>}
      {admins.status === "ready" && (
        <ul className="space-y-2">
          {admins.data.items.map((a) => (
            <li key={a.uid} className="flex flex-wrap items-center gap-3">
              <span>
                {a.name}
                {a.uid === me && ` (${t("admin.admins.you")})`}
              </span>
              <span className="text-secondary">
                {t("admin.admins.since", { date: when(a.addedAt) })}
              </span>
              {admins.data.items.length > 1 && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await provider?.removeAdmin(a.uid);
                      admins.reload();
                    })
                  }
                >
                  {t("admin.admins.remove")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="flex flex-wrap items-end gap-3" onSubmit={add}>
        <label className="space-y-1">
          <span>{t("admin.admins.username")}</span>
          <input name="username" required maxLength={32} className={field} />
        </label>
        <Button type="submit" disabled={busy}>
          {t("admin.admins.add")}
        </Button>
      </form>
      <Feedback message={message} />
    </section>
  );
}

// ── Audit log (FR7) ──────────────────────────────────────────────────────────────────────────

export function AuditSection(): ReactNode {
  const provider = useDataProvider();
  const [action, setAction] = useState<v2.AuditAction | "">("");
  const [pages, setPages] = useState<(string | null)[]>([null]);
  const audit = useResource(
    provider === null ? null : `audit:${action}:${pages.length}`,
    async () => {
      if (provider === null) throw new dp.DataProviderError("unauthenticated");
      const items: v2.AuditEntry[] = [];
      let invalid = 0;
      let next: string | null = null;
      for (const cursor of pages) {
        const page = await provider.listAudit({
          cursor,
          ...(action === "" ? {} : { action }),
        });
        items.push(...page.items);
        invalid += page.quarantine.count;
        next = page.nextCursor;
      }
      return { items, invalid, next };
    },
  );

  return (
    <section aria-labelledby="audit-title" className="space-y-3">
      <h2 id="audit-title" className="text-2xl font-semibold">
        {t("admin.audit.title")}
      </h2>
      <label className="block max-w-xs space-y-1">
        <span>{t("admin.audit.action")}</span>
        <select
          className={field}
          value={action}
          onChange={(e) => {
            setAction(e.target.value as v2.AuditAction | "");
            setPages([null]);
          }}
        >
          <option value="">{t("admin.audit.all")}</option>
          {v2.AuditActionSchema.options.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      {audit.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {audit.status === "error" && <p role="alert">{audit.error}</p>}
      {audit.status === "ready" && (
        <>
          {audit.data.invalid > 0 && (
            <p role="alert">{t("admin.invalid", { count: audit.data.invalid })}</p>
          )}
          {audit.data.items.length === 0 ? (
            <p>{t("admin.audit.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col">{t("admin.audit.when")}</th>
                    <th scope="col">{t("admin.audit.action")}</th>
                    <th scope="col">{t("admin.audit.actor")}</th>
                    <th scope="col">{t("admin.audit.target")}</th>
                    <th scope="col">{t("admin.audit.details")}</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.data.items.map((a) => (
                    <tr key={a.id}>
                      <td>{when(a.createdAt)}</td>
                      <td>{a.action}</td>
                      <td className="break-all">{a.actorUid}</td>
                      <td className="break-all">{a.targetId}</td>
                      <td>
                        {Object.entries(a.details ?? {})
                          .map(([k, v]) => `${k}: ${String(v)}`)
                          .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {audit.data.next !== null && (
            <Button variant="secondary" onClick={() => setPages((p) => [...p, audit.data.next])}>
              {t("admin.audit.more")}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

// ── Review queue (FR8) ───────────────────────────────────────────────────────────────────────

export function ReviewQueue(): ReactNode {
  const provider = useDataProvider();
  const queue = useResource(provider === null ? null : "review", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    const types = (await provider.listDeviceTypes()).items.filter((d) => d.status === "review");
    return Promise.all(
      types.map(async (d) => ({
        type: d,
        reports: (await provider.listDeviceTypeFeedback(d.id)).items.filter(
          (f) => f.kind === "report" && !f.resolved,
        ).length,
      })),
    );
  });
  return (
    <section aria-labelledby="review-title" className="space-y-3">
      <h2 id="review-title" className="text-2xl font-semibold">
        {t("admin.review.title")}
      </h2>
      {queue.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {queue.status === "error" && <p role="alert">{queue.error}</p>}
      {queue.status === "ready" &&
        (queue.data.length === 0 ? (
          <p>{t("admin.review.empty")}</p>
        ) : (
          <ul className="space-y-1">
            {queue.data.map(({ type, reports }) => (
              <li key={type.id}>
                <Link
                  className="underline"
                  href={`/app/device-types/type?id=${encodeURIComponent(type.id)}`}
                >
                  {type.name}
                </Link>{" "}
                <span className="text-secondary">
                  {t("admin.review.inReview")} · {t("admin.review.reports", { n: reports })}
                </span>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

// ── Announcements (FR9) ──────────────────────────────────────────────────────────────────────

export function AnnouncementsSection(): ReactNode {
  const provider = useDataProvider();
  const [nowMs] = useState(() => Date.now());
  const open = useResource(provider === null ? null : "announcements", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.listOpenAnnouncements();
  });
  const { busy, message, run } = useAction();

  function create(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const user = provider?.currentUser();
    if (provider == null || user == null) return;
    const startsAt = fromUtcInput(String(data.get("startsAt") ?? ""));
    const endsAt = fromUtcInput(String(data.get("endsAt") ?? ""));
    if (!(Number.isFinite(startsAt) && Number.isFinite(endsAt) && endsAt > startsAt)) {
      void run(async () => {
        throw new dp.DataProviderError("invalid-argument", { message: t("admin.ann.badWindow") });
      });
      return;
    }
    void run(async () => {
      await provider.createAnnouncement({
        schemaVersion: 2,
        id: dp.newOperationsId(),
        text: String(data.get("text") ?? "").trim(),
        level: data.get("level") === "warning" ? "warning" : "info",
        startsAt,
        endsAt,
        createdBy: user.uid,
        createdAt: Date.now(),
      });
      form.reset();
      open.reload();
    });
  }

  return (
    <section aria-labelledby="ann-title" className="space-y-3">
      <h2 id="ann-title" className="text-2xl font-semibold">
        {t("admin.ann.title")}
      </h2>
      {open.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {open.status === "error" && <p role="alert">{open.error}</p>}
      {open.status === "ready" &&
        (open.data.items.length === 0 ? (
          <p>{t("admin.ann.none")}</p>
        ) : (
          <ul className="space-y-2">
            {open.data.items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3">
                <span>{a.text}</span>
                <span className="text-secondary">
                  {t(a.level === "warning" ? "admin.ann.warning" : "admin.ann.info")} ·{" "}
                  {t("admin.ann.window", { from: when(a.startsAt), to: when(a.endsAt) })}
                </span>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await provider?.endAnnouncement(a.id);
                      open.reload();
                    })
                  }
                >
                  {t("admin.ann.end")}
                </Button>
              </li>
            ))}
          </ul>
        ))}
      <form className="space-y-3" onSubmit={create}>
        <label className="block space-y-1">
          <span>{t("admin.ann.text")}</span>
          <textarea name="text" required maxLength={500} rows={2} className={field} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span>{t("admin.ann.level")}</span>
            <select name="level" className={field} defaultValue="info">
              <option value="info">{t("admin.ann.info")}</option>
              <option value="warning">{t("admin.ann.warning")}</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span>{t("admin.ann.starts")}</span>
            <input
              type="datetime-local"
              name="startsAt"
              defaultValue={toUtcInput(nowMs)}
              className={field}
            />
          </label>
          <label className="block space-y-1">
            <span>{t("admin.ann.ends")}</span>
            <input
              type="datetime-local"
              name="endsAt"
              defaultValue={toUtcInput(nowMs + 86_400_000)}
              className={field}
            />
          </label>
        </div>
        <Button type="submit" disabled={busy}>
          {t("admin.ann.create")}
        </Button>
      </form>
      <Feedback message={message} />
    </section>
  );
}

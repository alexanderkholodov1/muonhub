"use client";

/** Connecting the person's own Firebase project, and moving recordings there (spec 0109). */
import React, { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@muonhub/ui";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { readFirebaseConfig } from "@muonhub/app-core/recordings/own-link";
import { useOwnStorage } from "./OwnStorageContext";
import { downloadPieces, formatSize, sizeOf } from "@muonhub/app-core/recordings/pieces";
import { saveBlob } from "@/lib/save-blob";

const field = "block w-full rounded-md border border-border bg-surface px-3 py-2";
const RULES_URL =
  "https://github.com/alexanderkholodov1/muonhub/blob/main/infra/firebase/own-storage.rules";

type Message = { ok: boolean; text: string } | null;

function Notice({ message }: { message: Message }): ReactNode {
  return message === null ? null : <p role={message.ok ? "status" : "alert"}>{message.text}</p>;
}

/** On the account page: which project it is. */
export function OwnStorageSection(): ReactNode {
  const provider = useDataProvider();
  const { setOwn } = useOwnStorage();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const link = useResource(provider === null ? null : "own-storage", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.getOwnStorage();
  });

  async function save(next: { apiKey: string; projectId: string } | null): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    try {
      await provider.setOwnStorage(next);
      setOwn(null);
      setMessage({ ok: true, text: t(next === null ? "own.forgotten" : "own.saved") });
      link.reload();
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const config = readFirebaseConfig(
      String(new FormData(event.currentTarget).get("config") ?? ""),
    );
    if (config === null) setMessage({ ok: false, text: t("own.config.invalid") });
    else void save(config);
  }

  return (
    <section
      id="own-storage"
      aria-labelledby="own-title"
      className="space-y-3 border-t border-border pt-6"
    >
      <h2 id="own-title" className="text-2xl font-semibold">
        {t("own.title")}
      </h2>
      <p className="text-secondary">{t("own.lead")}</p>
      {link.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {link.status === "error" && <p role="alert">{link.error}</p>}
      {link.status === "ready" && link.data !== null && (
        <div className="flex flex-wrap items-center gap-4">
          <p>{t("own.current", { project: link.data.projectId })}</p>
          <Button variant="secondary" disabled={busy} onClick={() => void save(null)}>
            {t("own.forget")}
          </Button>
        </div>
      )}
      {link.status === "ready" && link.data === null && (
        <>
          <ol className="list-decimal space-y-1 pl-6">
            <li>{t("own.step.project")}</li>
            <li>{t("own.step.account")}</li>
            <li>
              {t("own.step.rules")}{" "}
              <a className="underline" href={RULES_URL} rel="noreferrer" target="_blank">
                {t("own.step.rulesLink")}
              </a>
            </li>
            <li>{t("own.step.config")}</li>
          </ol>
          <form className="space-y-3" onSubmit={submit}>
            <label className="block space-y-1">
              <span>{t("own.config")}</span>
              <textarea name="config" rows={7} required className={`${field} font-mono text-sm`} />
            </label>
            <Button type="submit" disabled={busy}>
              {t("own.save")}
            </Button>
          </form>
        </>
      )}
      <Notice message={message} />
    </section>
  );
}

/** On a detector's page: the recordings in the own project, and the way out when space runs short. */
export function OwnRecordings({
  streamId,
  live,
  canMove,
  onMoved,
  connect = dp.connectOwnStorage,
}: {
  streamId: string;
  /** Pieces in MuonHub, outside the trash. */
  live: readonly v2.RawPiece[];
  canMove: boolean;
  /** The parent reloads, which replaces this part of the page, so it also shows the result. */
  onMoved: (message: { ok: boolean; text: string }) => void;
  connect?: typeof dp.connectOwnStorage;
}): ReactNode {
  const provider = useDataProvider();
  const { own: opened, setOwn } = useOwnStorage();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const link = useResource(provider === null ? null : "own-storage", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.getOwnStorage();
  });
  // Another person may have signed in on this page: only their own project counts.
  const own =
    link.status === "ready" && opened !== null && opened.projectId === link.data?.projectId
      ? opened
      : null;
  const pieces = useResource(own === null ? null : `own:${own.projectId}:${streamId}`, async () => {
    if (own === null) return [];
    return (await own.listRawPieces(streamId)).items;
  });
  if (provider === null || link.status !== "ready") {
    return link.status === "error" ? <p role="alert">{link.error}</p> : null;
  }
  if (link.data === null) {
    return (
      <Link className="underline" href="/app/account#own-storage">
        {t("own.connectLink")}
      </Link>
    );
  }
  const { apiKey, projectId } = link.data;

  async function run(action: () => Promise<string | null>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text !== null) setMessage({ ok: true, text });
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const next = connect({ apiKey, projectId });
      const { uid } = await next.signIn(
        String(form.get("email") ?? "").trim(),
        String(form.get("password") ?? ""),
      );
      try {
        await next.listRawPieces(streamId);
      } catch (error) {
        if (!(error instanceof dp.DataProviderError) || error.code !== "permission-denied")
          throw error;
        setMessage({ ok: false, text: t("own.refused", { uid }) });
        return null;
      }
      setOwn(next);
      return null;
    });
  }

  const move = (): Promise<void> =>
    run(async () => {
      if (own === null || provider === null) return null;
      try {
        for (const [i, p] of live.entries()) {
          setProgress({ done: i, total: live.length });
          const data = await provider.getRawPieceData(streamId, p.id);
          await own.putRawPiece({ piece: p, data });
          // Read back before MuonHub's copy goes to the trash (30 days more to undo).
          const back = await own.getRawPieceData(streamId, p.id);
          if (back.length !== data.length || back.some((b, k) => b !== data[k]))
            throw new dp.DataProviderError("invalid-data");
          await provider.trashRawPiece(streamId, p.id);
        }
      } catch (error) {
        onMoved({ ok: false, text: errorMessage(error) });
        return null;
      }
      onMoved({ ok: true, text: t("own.moved", { size: formatSize(sizeOf(live)) }) });
      return null;
    });

  const there = pieces.status === "ready" ? pieces.data : [];
  return (
    <div className="space-y-3">
      <h3 className="font-medium">{t("own.recordings", { project: projectId })}</h3>
      {own === null ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={signIn}>
          <label className="space-y-1">
            <span>{t("own.email")}</span>
            <input name="email" type="email" required autoComplete="off" className={field} />
          </label>
          <label className="space-y-1">
            <span>{t("own.password")}</span>
            <input name="password" type="password" required autoComplete="off" className={field} />
          </label>
          <Button type="submit" variant="secondary" disabled={busy}>
            {t("own.open")}
          </Button>
          <p className="w-full text-secondary">{t("own.passwordHelp")}</p>
        </form>
      ) : (
        <>
          {pieces.status === "loading" && <p role="status">{t("state.loading")}</p>}
          {pieces.status === "error" && <p role="alert">{pieces.error}</p>}
          {pieces.status === "ready" && (
            <p>
              {there.length === 0
                ? t("own.empty")
                : t("own.stored", { size: formatSize(sizeOf(there)) })}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            {there.length > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const blob = await downloadPieces(own, streamId, there, (done) => {
                      setProgress({ done, total: there.length });
                    });
                    saveBlob(blob, `muonhub-${streamId}-own.tsv`);
                    return null;
                  })
                }
              >
                {t("recording.download")}
              </Button>
            )}
            {canMove && live.length > 0 && (
              <Button variant="secondary" disabled={busy} onClick={() => void move()}>
                {t("own.move", { size: formatSize(sizeOf(live)) })}
              </Button>
            )}
          </div>
        </>
      )}
      {progress !== null && <p role="status">{t("own.progress", progress)}</p>}
      <Notice message={message} />
    </div>
  );
}

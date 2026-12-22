"use client";

/**
 * Account deletion (spec 0106 FR7). The user chooses what happens to each station and types their username to confirm. When Firebase wants a
 * recent sign-in, the section asks for it again (password or Google) and the user then retries.
 */
import React, { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@muonhub/ui";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";

const field = "block w-full rounded-md border border-border bg-surface px-3 py-2";

export function DeleteAccount({
  username,
  email,
}: {
  username: string;
  email: string | null;
}): ReactNode {
  const provider = useDataProvider();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const [choice, setChoice] = useState<Record<string, dp.StationFate["kind"]>>({});
  const [heir, setHeir] = useState<Record<string, string>>({});
  const stations = useResource(provider === null ? null : `fates:${username}`, async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.accountStations();
  });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function attempt(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      if (error instanceof dp.DataProviderError && error.code === "unauthenticated") {
        setReauth(true);
        setMessage({ ok: false, text: t("account.delete.reauth") });
      } else setMessage({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  const rows = stations.status === "ready" ? stations.data : [];

  function remove(): void {
    if (provider === null) return;
    void attempt(async () => {
      const fates: Record<string, dp.StationFate> = {};
      for (const { station, suggested } of rows) {
        const kind = choice[station.id] ?? suggested;
        if (kind !== "offer") fates[station.id] = { kind };
        else {
          const toUid = await provider.findUidByUsername((heir[station.id] ?? "").trim());
          if (toUid === null) {
            setMessage({ ok: false, text: t("account.delete.noHeir", { name: station.name }) });
            return;
          }
          fates[station.id] = { kind, toUid };
        }
      }
      await provider.deleteMyAccount(fates);
      setMessage({ ok: true, text: t("account.delete.done") });
      router.push("/");
    });
  }

  function signInAgain(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (provider === null || email === null) return;
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    void attempt(async () => {
      await provider.signInWithEmail(email, password);
      setReauth(false);
      setMessage(null);
    });
  }

  return (
    <section aria-labelledby="delete-title" className="space-y-3 border-t border-border pt-6">
      <h2 id="delete-title" className="text-2xl font-semibold">
        {t("account.delete.title")}
      </h2>
      <p className="text-secondary">{t("account.delete.lead")}</p>
      {reauth ? (
        <div className="space-y-3">
          {email !== null && (
            <form className="space-y-3" onSubmit={signInAgain}>
              <label className="block space-y-1">
                <span>{t("account.delete.password")}</span>
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className={field}
                />
              </label>
              <Button type="submit" disabled={busy}>
                {t("account.delete.signInAgain")}
              </Button>
            </form>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                if (provider === null) return;
                await provider.signInWithGoogle();
                setReauth(false);
                setMessage(null);
              })
            }
          >
            {t("account.delete.signInGoogle")}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {stations.status === "error" && <p role="alert">{stations.error}</p>}
          {rows.length > 0 && <p>{t("account.delete.stations")}</p>}
          {rows.map(({ station, suggested }) => {
            const kind = choice[station.id] ?? suggested;
            return (
              <div key={station.id} className="space-y-2">
                <label className="block space-y-1">
                  <span>{station.name}</span>
                  <select
                    className={field}
                    value={kind}
                    onChange={(e) =>
                      setChoice({
                        ...choice,
                        [station.id]: e.target.value as dp.StationFate["kind"],
                      })
                    }
                  >
                    <option value="offer">{t("account.delete.fate.offer")}</option>
                    <option value="custody">{t("account.delete.fate.custody")}</option>
                    <option value="delete">{t("account.delete.fate.delete")}</option>
                  </select>
                </label>
                {kind === "offer" && (
                  <label className="block space-y-1">
                    <span>{t("account.delete.heir", { name: station.name })}</span>
                    <input
                      className={field}
                      value={heir[station.id] ?? ""}
                      onChange={(e) => setHeir({ ...heir, [station.id]: e.target.value })}
                    />
                  </label>
                )}
              </div>
            );
          })}
          <p className="text-secondary">{t("account.delete.remains")}</p>
          <label className="block space-y-1">
            <span>{t("account.delete.confirmLabel", { username })}</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} className={field} />
          </label>
          <Button
            variant="secondary"
            disabled={busy || stations.status !== "ready" || typed.trim() !== username}
            onClick={remove}
          >
            {t("account.delete.button")}
          </Button>
        </div>
      )}
      {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}

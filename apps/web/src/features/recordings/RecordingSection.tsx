"use client";

/**
 * What a detector saves in the cloud (spec 0108): whoever records chooses simplified or complete,
 * downloads the complete recordings, and converts them to simplified to free space.
 */
import React, { useState, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { useAuth } from "@/features/auth/AuthProvider";
import {
  canManageDevicesAndStreams,
  resolveStationRole,
} from "@muonhub/app-core/stations/resolve-role";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { formatTime } from "@muonhub/app-core/dashboard/format";
import { OwnRecordings } from "./OwnStorage";
import {
  DAY_MS,
  downloadPieces,
  formatSize,
  minutesWithoutRow,
  sizeOf,
} from "@muonhub/app-core/recordings/pieces";
import { saveBlob } from "@/lib/save-blob";

const AGES = [0, 7, 30] as const;

interface Plan {
  pieces: v2.RawPiece[];
  missing: number;
}

export function RecordingSection({
  stream,
  station,
  onChanged,
}: {
  stream: v2.Stream;
  station: v2.Station;
  onChanged: () => void;
}): ReactNode {
  const provider = useDataProvider();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [age, setAge] = useState<number>(0);
  const [plan, setPlan] = useState<Plan | null>(null);
  const state = useResource(
    provider === null || user === null ? null : `recording:${stream.id}:${user.uid}`,
    async () => {
      if (provider === null || user === null) throw new dp.DataProviderError("unauthenticated");
      const [role, pieces] = await Promise.all([
        resolveStationRole(provider, station, user.uid),
        provider.listRawPieces(stream.id),
      ]);
      return { role, pieces: pieces.items };
    },
  );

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

  if (provider === null || user === null) return null;
  const mode: v2.RecordingMode = stream.recording ?? "simplified";
  const role = state.status === "ready" ? state.data.role : "non-member";
  const pieces = state.status === "ready" ? state.data.pieces : [];
  const live = pieces.filter((p) => p.trashedAt === undefined);
  const trash = pieces.filter((p) => p.trashedAt !== undefined);
  const canChoose = canManageDevicesAndStreams(role);
  const first = live[0];
  const last = live[live.length - 1];

  const choose = (next: v2.RecordingMode): Promise<void> =>
    run(async () => {
      await provider.setRecordingMode(stream.id, next);
      onChanged();
      return null;
    });

  const download = (): Promise<void> =>
    run(async () => {
      setProgress(0);
      saveBlob(
        await downloadPieces(provider, stream.id, live, setProgress),
        `muonhub-${stream.id}-complete.tsv`,
      );
      return null;
    });

  const review = (): Promise<void> =>
    run(async () => {
      const chosen = live.filter((p) => age === 0 || p.toTs < Date.now() - age * DAY_MS);
      setPlan({ pieces: chosen, missing: await minutesWithoutRow(provider, stream.id, chosen) });
      return null;
    });

  const convert = (chosen: readonly v2.RawPiece[]): Promise<void> =>
    run(async () => {
      try {
        for (const p of chosen) await provider.trashRawPiece(stream.id, p.id);
      } finally {
        // Also after a failure half-way: the list shows what was really converted.
        setPlan(null);
        state.reload();
      }
      return t("recording.convert.done", { size: formatSize(sizeOf(chosen)) });
    });

  const restore = (): Promise<void> =>
    run(async () => {
      try {
        for (const p of trash)
          if ((await provider.restoreRawPiece(stream.id, p.id)) === "person-full")
            throw new dp.DataProviderError("conflict", { message: t("recording.restore.full") });
      } catch (error) {
        if (error instanceof dp.DataProviderError && error.code === "conflict") {
          setMessage({ ok: false, text: t("recording.restore.full") });
          return null;
        }
        throw error;
      } finally {
        state.reload();
      }
      return t("recording.restored");
    });

  return (
    <section aria-labelledby="recording-title" className="space-y-4">
      <h2 id="recording-title" className="text-lg font-medium">
        {t("recording.title")}
      </h2>
      <fieldset disabled={busy || !canChoose} className="space-y-2">
        <legend className="sr-only">{t("recording.title")}</legend>
        {(["simplified", "complete"] as const).map((m) => (
          <label key={m} className="flex items-start gap-3">
            <input
              type="radio"
              name="recording"
              className="mt-1.5"
              checked={mode === m}
              onChange={() => void choose(m)}
            />
            <span>
              {t(`recording.${m}`)}
              <span className="block text-secondary">{t(`recording.${m}.help`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-secondary">{t("recording.computer")}</p>
      {mode === "complete" && <p className="text-secondary">{t("recording.delay")}</p>}
      {state.status === "loading" && <p role="status">{t("state.loading")}</p>}
      {state.status === "error" && <p role="alert">{state.error}</p>}
      {state.status === "ready" && mode === "complete" && live.length === 0 && (
        <p>{t("recording.none")}</p>
      )}
      {first !== undefined && last !== undefined && (
        <div className="space-y-2">
          <p>
            {t("recording.saved", {
              size: formatSize(sizeOf(live)),
              from: formatTime(first.fromTs),
              to: formatTime(last.toTs),
            })}
          </p>
          <Button variant="secondary" disabled={busy} onClick={() => void download()}>
            {t("recording.download")}
          </Button>
          {progress !== null && (
            <p role="status">
              {t("recording.downloading", { done: progress, total: live.length })}
            </p>
          )}
        </div>
      )}
      {role === "owner" && live.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-medium">{t("recording.convert.title")}</h3>
          <p className="text-secondary">{t("recording.convert.lead")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="block">{t("recording.convert.which")}</span>
              <select
                className="rounded-md border border-border bg-surface px-3 py-2"
                value={age}
                onChange={(e) => {
                  setAge(Number(e.target.value));
                  setPlan(null);
                }}
              >
                {AGES.map((d) => (
                  <option key={d} value={d}>
                    {d === 0
                      ? t("recording.convert.all")
                      : t("recording.convert.older", { days: d })}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="secondary" disabled={busy} onClick={() => void review()}>
              {t("recording.convert.review")}
            </Button>
          </div>
          {plan !== null && plan.pieces.length === 0 && <p>{t("recording.convert.nothing")}</p>}
          {plan !== null && plan.pieces.length > 0 && (
            <div className="space-y-2 rounded-md border border-border bg-surface px-4 py-3">
              <p>{t("recording.convert.frees", { size: formatSize(sizeOf(plan.pieces)) })}</p>
              <p role={plan.missing > 0 ? "alert" : undefined}>
                {plan.missing > 0
                  ? t("recording.convert.missing", { count: plan.missing })
                  : t("recording.convert.covered")}
              </p>
              <p>{t("recording.convert.undo")}</p>
              <Button disabled={busy} onClick={() => void convert(plan.pieces)}>
                {t("recording.convert.confirm")}
              </Button>
            </div>
          )}
        </div>
      )}
      {role === "owner" && trash.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p>{t("recording.trash", { size: formatSize(sizeOf(trash)) })}</p>
          <Button variant="secondary" disabled={busy} onClick={() => void restore()}>
            {t("recording.restore")}
          </Button>
        </div>
      )}
      {state.status === "ready" && canChoose && (
        <OwnRecordings
          streamId={stream.id}
          live={live}
          canMove={role === "owner"}
          onMoved={(result) => {
            setMessage(result);
            state.reload();
          }}
        />
      )}
      {message !== null && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}

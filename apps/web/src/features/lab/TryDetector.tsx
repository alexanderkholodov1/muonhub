"use client";

/** A detector read by the browser itself: nothing is installed, stored or sent (spec 0102 FR4). */
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@muonhub/ui";
import { v2 } from "@muonhub/shared";
import { LiveCharts } from "@/features/dashboard/LiveWindow";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { reader, readPort, type Tally } from "@muonhub/app-core/lab/serial";
import { browserSerial } from "./browser-serial";

const TYPES = v2.BUILTIN_DEVICE_TYPES.filter((d) => d.sampling === undefined);
const EMPTY: Tally = { events: [], unread: 0, total: 0, lastLine: "" };

export function TryDetector(): ReactNode {
  const [typeId, setTypeId] = useState(TYPES[0]?.id ?? "");
  const [running, setRunning] = useState<AbortController | null>(null);
  const [tally, setTally] = useState(EMPTY);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const open = useRef<AbortController | null>(null);

  useEffect(() => {
    setSupported(browserSerial() !== null);
    return () => open.current?.abort();
  }, []);

  async function start(): Promise<void> {
    const type = TYPES.find((d) => d.id === typeId);
    const serial = browserSerial();
    if (type === undefined || serial === null) return;
    setError(null);
    let port;
    try {
      port = await serial.requestPort();
    } catch {
      return; // The person closed the browser's own list without choosing.
    }
    const control = new AbortController();
    open.current = control;
    setRunning(control);
    let state = EMPTY;
    setTally(state);
    const take = reader(type);
    const timer = setInterval(() => {
      setNow(Date.now());
      setTally(state);
    }, 1000);
    try {
      await readPort(
        port,
        type.transport.baud,
        (lines) => (state = take(state, lines, Date.now())),
        control.signal,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      clearInterval(timer);
      setTally(state);
      setRunning(null);
      open.current = null;
    }
  }

  return (
    <section aria-labelledby="try-title" className="space-y-4">
      <h2 id="try-title" className="text-2xl font-semibold">
        {t("lab.try.title")}
      </h2>
      <p className="max-w-3xl text-secondary">{t("lab.try.lead")}</p>
      {!supported && <p role="alert">{t("lab.try.unsupported")}</p>}
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1">
          <span className="block">{t("lab.try.type")}</span>
          <select
            className="rounded-md border border-border bg-surface px-3 py-2"
            value={typeId}
            disabled={running !== null}
            onChange={(e) => setTypeId(e.target.value)}
          >
            {TYPES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        {running === null ? (
          <Button disabled={!supported} onClick={() => void start()}>
            {t("lab.try.connect")}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => running.abort()}>
            {t("lab.try.stop")}
          </Button>
        )}
      </div>
      {error !== null && <p role="alert">{error}</p>}
      {(running !== null || tally.total > 0) && (
        <>
          <p role="status">{t("lab.try.count", { total: tally.total, unread: tally.unread })}</p>
          {tally.lastLine !== "" && (
            <p className="overflow-x-auto font-mono text-sm text-secondary">{tally.lastLine}</p>
          )}
          <LiveCharts events={tally.events} now={now} />
        </>
      )}
    </section>
  );
}

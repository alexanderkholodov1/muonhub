/** Reading a detector from the browser (spec 0102 FR4). Pure parts apart from `readPort`. */
import { createParser } from "@muonhub/byod";
import type { v2 } from "@muonhub/shared";

/** The part of the Web Serial API this uses; TypeScript's DOM types do not include it. */
export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
}
export interface SerialLike {
  requestPort(): Promise<SerialPortLike>;
}

export const browserSerial = (): SerialLike | null =>
  (globalThis.navigator as (Navigator & { serial?: SerialLike }) | undefined)?.serial ?? null;

const MAX_LINE = 4096;

/** Cuts text into lines; MuNRa sometimes joins two records after `COSMIC`. */
export function lineCutter(): (text: string) => string[] {
  let rest = "";
  return (text) => {
    const parts = (rest + text).replace(/COSMIC(?=\d)/g, "COSMIC\n").split(/\r\n|\n|\r(?!$)/);
    rest = (parts.pop() ?? "").slice(-MAX_LINE);
    return parts.filter((l) => l.trim() !== "");
  };
}

export interface Tally {
  events: v2.LiveEvent[];
  unread: number;
  total: number;
  lastLine: string;
}

const KEEP_MS = 6 * 60_000;

export function reader(type: v2.DeviceType): (tally: Tally, lines: string[], at: number) => Tally {
  const parser = createParser(type);
  return (tally, lines, at) => {
    const events = tally.events.filter((e) => e.t >= at - KEEP_MS);
    let { unread, total } = tally;
    for (const line of lines) {
      const r = parser.parse(line);
      if (r.kind === "header") continue;
      if (r.kind === "malformed") unread += 1;
      else {
        total += 1;
        events.push({ t: at, amplitude: r.event.amplitude?.value ?? r.event.adc ?? 0 });
      }
    }
    return { events, unread, total, lastLine: lines[lines.length - 1] ?? tally.lastLine };
  };
}

/** Reads until the port closes or `signal` aborts; always leaves the port closed. */
export async function readPort(
  port: SerialPortLike,
  baudRate: number,
  onLines: (lines: string[]) => void,
  signal: AbortSignal,
): Promise<void> {
  await port.open({ baudRate });
  const source = port.readable?.getReader();
  const stop = (): void => void source?.cancel().catch(() => undefined);
  signal.addEventListener("abort", stop);
  if (signal.aborted) stop();
  try {
    const cut = lineCutter();
    const decoder = new TextDecoder();
    // The first line is almost always cut: the device was already sending.
    let first = true;
    while (source !== undefined) {
      const { value, done } = await source.read();
      if (done) break;
      const lines = cut(decoder.decode(value, { stream: true }));
      if (lines.length === 0) continue;
      onLines(first ? lines.slice(1) : lines);
      first = false;
    }
  } finally {
    signal.removeEventListener("abort", stop);
    source?.releaseLock();
    await port.close();
  }
}

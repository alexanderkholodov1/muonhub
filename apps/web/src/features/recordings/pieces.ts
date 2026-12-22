/** Complete recordings in the browser (spec 0108): sizes, what a conversion loses, and the download. */
import type { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";

export const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(0)} kB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}

export const sizeOf = (pieces: readonly v2.RawPiece[]): number =>
  pieces.reduce((sum, p) => sum + p.bytes, 0);

/** Whole minutes with events that have no row per minute: a conversion would lose them. */
export async function minutesWithoutRow(
  provider: Pick<dp.DataProviderV2, "readMinutes">,
  streamId: string,
  pieces: readonly v2.RawPiece[],
): Promise<number> {
  let missing = 0;
  for (const p of pieces) {
    const fromTs = Math.ceil(p.fromTs / MINUTE_MS) * MINUTE_MS;
    const toTs = Math.floor(p.toTs / MINUTE_MS) * MINUTE_MS;
    let rows = 0;
    // A piece spans at most 6 hours, so one page of 1000 holds all its minutes.
    if (fromTs < toTs)
      rows = (await provider.readMinutes(streamId, { fromTs, toTs, limit: 1000 })).items.length;
    missing += Math.max(0, p.minutes - rows);
  }
  return missing;
}

export async function gunzip(data: Uint8Array): Promise<string> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** One row per line: UTC time, milliseconds, and the line as the detector sent it. */
export function piecesToRows(text: string, fromTs: number): string {
  return v2
    .decodeRawLines(text, fromTs)
    .map((l) => `${new Date(l.ts).toISOString()}\t${String(l.ts)}\t${l.text}\n`)
    .join("");
}

/** The pieces as one file, read one at a time so that only the result is held. */
export async function downloadPieces(
  provider: Pick<dp.DataProviderV2, "getRawPieceData">,
  streamId: string,
  pieces: readonly v2.RawPiece[],
  onProgress: (done: number) => void,
): Promise<Blob> {
  const parts: Blob[] = [new Blob(["# time_utc\ttime_ms\tline\n"])];
  for (const [i, p] of pieces.entries()) {
    const text = await gunzip(await provider.getRawPieceData(streamId, p.id));
    parts.push(new Blob([piecesToRows(text, p.fromTs)]));
    onProgress(i + 1);
  }
  return new Blob(parts, { type: "text/tab-separated-values" });
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

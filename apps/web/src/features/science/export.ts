/**
 * Export of a science result with its parameter card (spec 0095 B-M3-08): CSV (card as comment
 * lines on top), JSON (card + data) and PNG (the chart with the card's summary drawn under it).
 * Everything happens in the browser; nothing is uploaded.
 */
import { tableToCsv, type ParameterCard } from "@muonhub/physics";

export function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportCsv(
  name: string,
  card: ParameterCard,
  header: readonly string[],
  rows: readonly (readonly (number | string | undefined | null)[])[],
): void {
  download(`${name}.csv`, new Blob([tableToCsv(card, header, rows)], { type: "text/csv" }));
}

export function exportJson(name: string, card: ParameterCard, data: unknown): void {
  const text = JSON.stringify({ card, data }, null, 2);
  download(`${name}.json`, new Blob([text], { type: "application/json" }));
}

/** Short text lines of a card, drawn under the PNG chart. */
export function cardSummaryLines(card: ParameterCard): string[] {
  return [
    `MuonHub ${card.kind} · physics ${card.code.physicsVersion}${card.code.build === undefined ? "" : ` · build ${card.code.build}`} · ${new Date(card.createdAt).toISOString()}`,
    ...card.inputs.map(
      (i) =>
        `${i.label ?? i.streamId} · view ${i.viewId}${i.viewVersion === undefined ? "" : ` v${i.viewVersion}`} · ${new Date(i.fromTs).toISOString()} → ${new Date(i.toTs).toISOString()}`,
    ),
    `parameters: ${JSON.stringify(card.parameters)}`.slice(0, 220),
  ];
}

/** Renders an inline SVG chart plus the card summary into a PNG and downloads it. */
export async function exportPng(
  name: string,
  svg: SVGSVGElement,
  card: ParameterCard,
): Promise<void> {
  const box = svg.viewBox.baseVal;
  const width = box.width || 800;
  const height = box.height || 320;
  const lines = cardSummaryLines(card);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = (height + 18 * lines.length + 16) * scale;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("Canvas is not available in this browser.");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#0b0f17";
  ctx.fillRect(0, 0, width, canvas.height / scale);
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("The chart could not be rendered as an image."));
      img.src = url;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
  ctx.fillStyle = "#c9d1dc";
  ctx.font = "12px monospace";
  lines.forEach((l, i) => ctx.fillText(l, 8, height + 18 * (i + 1)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob === null) throw new Error("The image could not be created.");
  download(`${name}.png`, blob);
}

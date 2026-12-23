import type { ParameterCard } from "@muonhub/physics";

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

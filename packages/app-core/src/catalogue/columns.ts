import { proposeMappings, type ColumnStat, type Detection } from "@muonhub/byod";
import type { v2 } from "@muonhub/shared";

export interface ColumnRow {
  readonly column: ColumnStat;
  readonly field: v2.FieldMapping;
  readonly reason: string;
}

/** Every column with its proposal, or `ignored` when nothing was proposed. */
export function rowsOf(detection: Detection): ColumnRow[] {
  const proposals = proposeMappings(detection.columns);
  return detection.columns.map((column) => {
    const p = proposals.find((x) => x.field.source === column.source);
    return {
      column,
      field: p?.field ?? { source: column.source, quantity: "ignored", unit: "none" },
      reason: p?.reason ?? "",
    };
  });
}

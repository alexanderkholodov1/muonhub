/**
 * Reproducible parameter card (spec 0095 FR8; reset record A.7.3: "every result carries a
 * reproducible card of parameters and versions"). The card names the inputs (streams, views and
 * ranges), every parameter, and the code (physics version and the functions used), so the same
 * card applied to the same stored data gives the same numbers. Pure: the caller passes the time.
 */
import { PHYSICS_VERSION, type Provenance } from "./provenance.js";

export interface CardInput {
  readonly streamId: string;
  /** "raw" or the id of a stored view. */
  readonly viewId: string;
  readonly viewVersion?: number;
  readonly label?: string;
  readonly fromTs: number;
  readonly toTs: number;
}

export interface ParameterCard {
  readonly kind: string;
  readonly inputs: readonly CardInput[];
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly code: {
    readonly physicsVersion: string;
    /** `fn@version` of each function, de-duplicated, in first-use order. */
    readonly functions: readonly string[];
    /** Build of the app that made it (`git describe`), when known. */
    readonly build?: string;
  };
  readonly createdAt: number;
}

export function makeCard(args: {
  readonly kind: string;
  readonly inputs: readonly CardInput[];
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly provenances: readonly Provenance[];
  readonly createdAt: number;
  readonly build?: string;
}): ParameterCard {
  const functions: string[] = [];
  for (const p of args.provenances) {
    const id = `${p.fn}@${p.version}`;
    if (!functions.includes(id)) functions.push(id);
  }
  return {
    kind: args.kind,
    inputs: args.inputs,
    parameters: args.parameters,
    code: {
      physicsVersion: PHYSICS_VERSION,
      functions,
      ...(args.build === undefined ? {} : { build: args.build }),
    },
    createdAt: args.createdAt,
  };
}

/** The card as `# key: value` comment lines, for the head of a CSV export. */
export function cardToCsvComments(card: ParameterCard): string {
  const lines = [
    `# muonhub parameter card: ${card.kind}`,
    `# created: ${new Date(card.createdAt).toISOString()}`,
    `# physics: ${card.code.physicsVersion}${card.code.build === undefined ? "" : ` build ${card.code.build}`}`,
    `# functions: ${card.code.functions.join(" ")}`,
  ];
  for (const i of card.inputs) {
    lines.push(
      `# input: stream=${i.streamId} view=${i.viewId}${i.viewVersion === undefined ? "" : ` v${i.viewVersion}`} from=${new Date(i.fromTs).toISOString()} to=${new Date(i.toTs).toISOString()}`,
    );
  }
  lines.push(`# parameters: ${JSON.stringify(card.parameters)}`);
  return lines.join("\n") + "\n";
}

/** A table as CSV with the card on top; empty cells for absent values (never 0). */
export function tableToCsv(
  card: ParameterCard,
  header: readonly string[],
  rows: readonly (readonly (number | string | undefined | null)[])[],
): string {
  const cell = (v: number | string | undefined | null): string => {
    if (v === undefined || v === null) return "";
    if (typeof v !== "string") return String(v);
    // Names come from other people: a spreadsheet must show "=…" as text, never run it.
    const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return (
    cardToCsvComments(card) +
    [header.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n") +
    "\n"
  );
}

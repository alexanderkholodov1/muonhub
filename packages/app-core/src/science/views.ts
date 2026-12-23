/** A recipe saved as a view, and the values a view gives, stored with where they came from (spec 0095). */
import { v2 as dp } from "@muonhub/data-provider";
import type { v2 } from "@muonhub/shared";
import { PHYSICS_VERSION, type RecipeInput, type RecipeResult } from "@muonhub/physics";
import type { StreamOption, ViewOption } from "./data.js";
import { draftToSteps, type RecipeDraft } from "./recipe-draft.js";

const nextVersion = (items: readonly { id: string; version: number }[], id: string): number =>
  items.filter((r) => r.id === id).reduce((m, r) => Math.max(m, r.version), 0) + 1;

/** Stores the recipe and the stream's view that uses it, each as its next version; returns the view's id. */
export async function saveRecipeView(
  provider: Pick<dp.DataProviderV2, "addRecipe" | "addView" | "listViews">,
  o: {
    readonly stream: Pick<StreamOption, "streamId" | "stationId">;
    readonly draft: RecipeDraft;
    readonly unit: "mV" | "adc" | undefined;
    readonly recipes: readonly v2.Recipe[];
    readonly authorUid: string;
    readonly now: number;
  },
): Promise<string> {
  const { stream, draft } = o;
  const steps = draftToSteps(draft, o.unit);
  const id =
    draft.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "recipe";
  const version = nextVersion(o.recipes, id);
  const common = { schemaVersion: 2 as const, id, name: draft.name, steps };
  const made = { authorUid: o.authorUid, createdAt: o.now };
  await provider.addRecipe({ ...common, version, stationId: stream.stationId, ...made });
  await provider.addView({
    ...common,
    version: nextVersion((await provider.listViews(stream.streamId)).items, id),
    streamId: stream.streamId,
    recipe: { id, version },
    ...made,
  });
  return id;
}

/** The derived record of a view's result: its values, and everything needed to compute them again. */
export function derivedRecord(o: {
  readonly streamId: string;
  readonly view: ViewOption;
  readonly input: RecipeInput;
  readonly result: RecipeResult;
  readonly label: string;
  readonly requestedBy: string;
  readonly now: number;
  readonly build?: string;
}): Parameters<dp.DataProviderV2["materializeView"]>[0] {
  const { view: v, input, result: r, build } = o;
  return {
    schemaVersion: 2,
    id: dp.randomId(),
    streamId: o.streamId,
    derived: true,
    label: o.label.trim(),
    requestedBy: o.requestedBy,
    producedBy: "web",
    source: {
      viewId: v.id,
      ...(v.version === undefined ? {} : { viewVersion: v.version }),
      steps: [...v.steps],
      fromTs: input.fromTs,
      toTs: input.toTs,
      physicsVersion: PHYSICS_VERSION,
      ...(build === undefined ? {} : { build }),
    },
    quantity: r.quantity,
    unit: r.unit,
    binMs: r.binMs,
    ts: r.points.map((p) => p.start),
    value: r.points.map((p) => p.value),
    sigma: r.points.map((p) => p.sigma),
    uncorrected: r.points.map((p) => p.uncorrected),
    applied: [...r.applied],
    notApplied: [...r.notApplied],
    excludedCells: r.excludedCells,
    ...(r.effectiveThreshold === undefined ? {} : { effectiveThreshold: r.effectiveThreshold }),
    createdAt: o.now,
  };
}

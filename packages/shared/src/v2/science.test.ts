import { describe, expect, it } from "vitest";
import {
  CalibrationParameterSchema,
  DerivedSeriesSchema,
  RecipeSchema,
  ViewSchema,
  versionedDocId,
} from "./index.js";

const STATION = "a".repeat(20);
const STREAM = "b".repeat(20);

const recipe = {
  schemaVersion: 2,
  id: "filtered",
  version: 1,
  stationId: STATION,
  name: "Filtered",
  steps: [
    { kind: "calibration", mode: "valid-at-time" },
    { kind: "amplitudeThreshold", source: "value", value: 30, unit: "mV" },
    { kind: "deadTime", enabled: true },
    { kind: "pressure", enabled: true, source: "fixed", betaPercentPerHpa: -0.12, p0Hpa: 768 },
    { kind: "timeWindow", fromTs: 0 },
    { kind: "bin", minutes: 60 },
  ],
  authorUid: "u1",
  createdAt: 1,
};

describe("science contracts (spec 0095)", () => {
  it("recipes and views validate their declarative steps", () => {
    expect(RecipeSchema.parse(recipe).steps).toHaveLength(6);
    expect(() => RecipeSchema.parse({ ...recipe, steps: [{ kind: "smooth" }] })).toThrow();
    expect(() => RecipeSchema.parse({ ...recipe, steps: [{ kind: "bin", minutes: 0 }] })).toThrow();
    const view = {
      schemaVersion: 2,
      id: "v1",
      version: 1,
      streamId: STREAM,
      name: "Filtered view",
      recipe: { id: "filtered", version: 1 },
      steps: recipe.steps,
      authorUid: "u1",
      createdAt: 1,
    };
    expect(ViewSchema.parse(view).recipe.version).toBe(1);
    expect(versionedDocId("filtered", 3)).toBe("filtered_v3");
  });

  it("calibration parameters accept the automatic origin and a routine id", () => {
    const p = { value: 1, unit: "mV", origin: "automatic", locked: false, routine: "fitMpv@2.0.0" };
    expect(CalibrationParameterSchema.parse(p).routine).toBe("fitMpv@2.0.0");
    expect(() => CalibrationParameterSchema.parse({ ...p, origin: "suggested" })).toThrow();
  });

  it("derived series are labelled, aligned and carry provenance", () => {
    const d = {
      schemaVersion: 2,
      id: "d1",
      streamId: STREAM,
      derived: true,
      label: "Pressure-corrected hourly rate",
      requestedBy: "u1",
      producedBy: "web",
      source: {
        viewId: "v1",
        viewVersion: 1,
        steps: [],
        fromTs: 0,
        toTs: 3_600_000,
        physicsVersion: "2.0.0",
      },
      quantity: "rate",
      unit: "s⁻¹",
      binMs: 3_600_000,
      ts: [0],
      value: [2.4],
      sigma: [0.02],
      uncorrected: [false],
      applied: ["deadTime"],
      notApplied: [],
      excludedCells: 0,
      createdAt: 1,
    };
    expect(DerivedSeriesSchema.parse(d).derived).toBe(true);
    expect(() => DerivedSeriesSchema.parse({ ...d, derived: false })).toThrow();
    expect(() => DerivedSeriesSchema.parse({ ...d, value: [] })).toThrow();
    expect(() => DerivedSeriesSchema.parse({ ...d, uncorrected: [] })).toThrow();
    const twice = [
      { kind: "bin", minutes: 5 },
      { kind: "bin", minutes: 60 },
    ];
    expect(() =>
      DerivedSeriesSchema.parse({ ...d, source: { ...d.source, steps: twice } }),
    ).toThrow();
    expect(() => DerivedSeriesSchema.parse({ ...d, source: { ...d.source, toTs: 0 } })).toThrow();
  });
});

import type { v2 } from "@muonhub/shared";

/** A recipe as a form holds it, before it becomes steps. */
export interface RecipeDraft {
  name: string;
  deadTime: boolean;
  pressure: "off" | "calibration" | "fixed";
  beta: number;
  p0: number;
  calibration: boolean;
  threshold: "off" | "value" | "calibration";
  thresholdValue: number;
  binMinutes: number;
}

export function draftToSteps(d: RecipeDraft, unit?: "mV" | "adc"): v2.RecipeStep[] {
  const steps: v2.RecipeStep[] = [];
  if (d.calibration) steps.push({ kind: "calibration", mode: "valid-at-time" });
  if (d.threshold !== "off") {
    steps.push(
      d.threshold === "value"
        ? {
            kind: "amplitudeThreshold",
            source: "value",
            value: d.thresholdValue,
            ...(unit === undefined ? {} : { unit }),
          }
        : { kind: "amplitudeThreshold", source: "calibration" },
    );
  }
  steps.push({ kind: "deadTime", enabled: d.deadTime });
  if (d.pressure !== "off") {
    steps.push(
      d.pressure === "fixed"
        ? {
            kind: "pressure",
            enabled: true,
            source: "fixed",
            betaPercentPerHpa: d.beta,
            p0Hpa: d.p0,
          }
        : { kind: "pressure", enabled: true, source: "calibration" },
    );
  }
  steps.push({ kind: "bin", minutes: d.binMinutes });
  return steps;
}

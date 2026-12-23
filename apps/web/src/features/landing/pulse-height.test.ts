import { expect, it } from "vitest";
import { pulseHeight } from "./LiveVisuals";

it("maps pulse sizes to bar heights", () => {
  expect(pulseHeight(0.3)).toBeCloseTo(0.15, 10);
  expect(pulseHeight(70)).toBeCloseTo(1, 10);
  expect(pulseHeight(1000)).toBe(1);
});

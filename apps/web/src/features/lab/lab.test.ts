/** Spec 0102 CA4: the drawing of the plates. */
import { describe, expect, it } from "vitest";
import { facesOf } from "./box3d";

describe("plates in space", () => {
  const plate = (id: string, z: number, tiltDeg = 0) => ({
    id,
    label: id,
    x: 0,
    y: 0,
    z,
    side: 10,
    thickness: 1,
    tiltDeg,
  });
  it("seen from above, the upper plate is drawn last and shows its whole face", () => {
    const faces = facesOf([plate("top", 5), plate("bottom", -5)], 0, 90);
    expect(faces.at(-1)?.id).toBe("top");
    expect(faces.at(-1)?.light).toBeCloseTo(1);
    const xs = faces.at(-1)!.points.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10);
  });
  it("a plate on edge, seen from above, shows its thickness", () => {
    const ys = facesOf([plate("a", 0, 90)], 0, 90).flatMap((f) => f.points.map((p) => p[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(1);
  });
});

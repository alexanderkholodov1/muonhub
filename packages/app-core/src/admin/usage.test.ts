import { describe, expect, it } from "vitest";
import { formatFigure, fromUtcInput, parseFigure, toReadings, toUtcInput } from "./usage.js";

describe("parseFigure", () => {
  it("reads plain numbers and console units, and flags the rest", () => {
    expect(parseFigure("")).toBeUndefined();
    expect(parseFigure("1,234")).toBe(1234);
    expect(parseFigure("1.5 GB")).toBe(1.5e9);
    expect(parseFigure("350mb")).toBe(350e6);
    expect(parseFigure("lots")).toBeNaN();
  });
});

describe("figures and times of the admin area", () => {
  it("writes bytes as the console does and everything else as a whole number", () => {
    expect(formatFigure("rtdbStorageBytes", 1_500_000_000)).toBe("1.50 GB");
    expect(formatFigure("rtdbStorageBytes", 999)).toBe("999 B");
    expect(formatFigure("firestoreReadsDay", 12_345.4)).toBe("12,345");
  });

  it("reads back the UTC minute it wrote, and nothing from an empty field", () => {
    const at = Date.UTC(2026, 11, 23, 14, 5);
    expect(toUtcInput(at)).toBe("2026-12-23T14:05");
    expect(fromUtcInput(toUtcInput(at))).toBe(at);
    expect(fromUtcInput("")).toBeNaN();
  });

  it("keeps only the time and the figures of a stored reading", () => {
    const stored = { schemaVersion: 2, takenAt: 5, values: { firestoreReadsDay: 1 } };
    expect(toReadings([stored as never])).toEqual([
      { takenAt: 5, values: { firestoreReadsDay: 1 } },
    ]);
  });
});

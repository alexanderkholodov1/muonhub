import { describe, expect, it } from "vitest";
import { DeviceTypeSchema, MUNRA } from "./index.js";

const withHeader = (headerPattern: string) =>
  DeviceTypeSchema.safeParse({ ...MUNRA, parser: { ...MUNRA.parser, headerPattern } }).success;

describe("a header pattern runs on other people's machines (spec 0098)", () => {
  it("takes the simple ones, as the built-in types and the detection write them", () => {
    for (const p of ["^[A-Za-z#]", "^\\s*(?:Count|Time\\(ms\\))", "^#.*", "^\\d{4}-", "^a|b"])
      expect(withHeader(p), p).toBe(true);
  });

  it("refuses those that can take for ever, and those that are not patterns", () => {
    for (const p of [
      "^(a+)+$",
      "^(?:a|a)*b",
      "a",
      "^.*a.*b",
      "^(a)\\1",
      "^(?=a)",
      "^(",
      "^a{1,}b*",
      "",
    ])
      expect(withHeader(p), p).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next.js";

describe("where to go after signing in", () => {
  it.each([
    null,
    "",
    "javascript:alert(1)",
    "/\\evil.example",
    "/\tevil.example",
    " //evil.example",
    "/\n/evil.example",
  ])("rejects unsafe next %s", (next) => {
    expect(safeNext(next)).toBe("/app");
  });

  it("keeps a local path with its query", () => {
    expect(safeNext("/app/station?id=a")).toBe("/app/station?id=a");
    expect(safeNext(null)).toBe("/app");
  });
});

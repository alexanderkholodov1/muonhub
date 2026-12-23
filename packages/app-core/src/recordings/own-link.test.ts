import { describe, expect, it } from "vitest";
import { readFirebaseConfig } from "./own-link.js";

describe("the person's own project (spec 0109)", () => {
  it("reads the configuration as Firebase shows it", () => {
    const want = { apiKey: "AIzaSy-x_1", projectId: "my-muons" };
    expect(
      readFirebaseConfig(
        'const firebaseConfig = {\n apiKey: "AIzaSy-x_1",\n projectId: "my-muons" };',
      ),
    ).toEqual(want);
    expect(readFirebaseConfig(JSON.stringify(want))).toEqual(want);
    expect(readFirebaseConfig("hello")).toBeNull();
  });
});

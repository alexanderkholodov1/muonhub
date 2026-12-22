import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadOrCreatePanelToken } from "../panel/token.js";
import { createFileCredentialStore } from "../sync/credentials.js";
import { openToOthers } from "./private-file.js";

it("the agent reads its own secrets again after a restart, on every platform", () => {
  const dir = mkdtempSync(join(tmpdir(), "private-"));
  try {
    const path = join(dir, "credentials");
    createFileCredentialStore(path).write("token");
    expect(createFileCredentialStore(path).read()).toBe("token");
    const panel = join(dir, "panel-token");
    expect(loadOrCreatePanelToken(panel)).toBe(loadOrCreatePanelToken(panel));
    chmodSync(path, 0o644);
    expect(openToOthers(path, "win32")).toBeNull();
    // Node on Windows reports 666, so the POSIX branch refuses here too.
    expect(openToOthers(path, "linux")).not.toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

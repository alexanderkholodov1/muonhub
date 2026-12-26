import { v2 as dp } from "@muonhub/data-provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../log.js";
import { Reporter } from "../reporter.js";
import { AuthManager, RESTORE_RETRY_MIN_MS } from "./auth.js";

const user = { uid: "u1", email: null, emailVerified: true };

/** A sign-in service that answers each attempt with the next of `answers` (then with success). */
function setup(answers: dp.DataErrorCode[]) {
  let attempts = 0;
  let current: typeof user | null = null;
  const provider = {
    currentUser: () => current,
    signInWithEmail: async () => {
      throw new dp.DataProviderError("unavailable");
    },
    signOut: async () => {
      current = null;
    },
  } as unknown as dp.DataProviderV2;
  const auth = new AuthManager(
    provider,
    {
      getRefreshToken: () => "token",
      signInWithRefreshToken: async () => {
        attempts += 1;
        const code = answers.shift();
        if (code !== undefined) throw new dp.DataProviderError(code);
        current = user;
        return user;
      },
    },
    { read: () => "token", write: () => undefined, clear: () => undefined },
    new Reporter(createLogger({ level: "error" })),
  );
  return { auth, attempts: () => attempts };
}

describe("signing in again after a start without network", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tries again until the network is back, waiting longer each time", async () => {
    const { auth, attempts } = setup(["unavailable", "unavailable"]);
    const states: string[] = [];
    auth.onChange((s) => states.push(s));
    expect(await auth.restore()).toBe("failed");
    await vi.advanceTimersByTimeAsync(RESTORE_RETRY_MIN_MS);
    expect(attempts()).toBe(2);
    await vi.advanceTimersByTimeAsync(RESTORE_RETRY_MIN_MS);
    expect(attempts()).toBe(2);
    await vi.advanceTimersByTimeAsync(RESTORE_RETRY_MIN_MS);
    expect(attempts()).toBe(3);
    expect(auth.isSignedIn()).toBe(true);
    expect(states.at(-1)).toBe("signed-in");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(attempts()).toBe(3);
  });

  it("does not insist when the sign-in was revoked, nor after it is stopped", async () => {
    const revoked = setup(["unauthenticated"]);
    expect(await revoked.auth.restore()).toBe("failed");
    const stopped = setup(["unavailable"]);
    expect(await stopped.auth.restore()).toBe("failed");
    stopped.auth.stop();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect([revoked.attempts(), stopped.attempts()]).toEqual([1, 1]);
  });

  it("goes on trying after a person's sign-in fails without network", async () => {
    const { auth, attempts } = setup(["unavailable"]);
    expect(await auth.restore()).toBe("failed");
    await expect(auth.signIn("a@example.org", "x")).rejects.toMatchObject({ code: "unavailable" });
    await vi.advanceTimersByTimeAsync(RESTORE_RETRY_MIN_MS);
    expect(attempts()).toBe(2);
    expect(auth.isSignedIn()).toBe(true);
  });

  it("stays signed out when somebody signs out while it waits for the answer", async () => {
    const { auth } = setup([]);
    const waiting = auth.restore();
    await auth.signOut();
    expect(await waiting).toBe("none");
    expect(auth.isSignedIn()).toBe(false);
    const late = setup(["unavailable"]);
    const stopping = late.auth.restore();
    late.auth.stop();
    expect(await stopping).toBe("failed");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(late.attempts()).toBe(1);
  });
});

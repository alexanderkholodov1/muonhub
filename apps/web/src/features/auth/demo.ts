import { v2 as dp } from "@muonhub/data-provider";

/** The one demo account of the local emulators; nothing real, nobody's address. */
export const DEMO_ACCOUNT = {
  email: "demo@muonhub.test",
  password: "demo-muonhub",
  username: "demo",
  displayName: "Demo",
} as const;

/**
 * The Demo button exists only against the local emulators: both flags must be "1", so a build for
 * a cloud project never shows it, even if NEXT_PUBLIC_DEMO_LOGIN leaked into its environment.
 */
export function demoLoginEnabled(): boolean {
  return (
    process.env.NEXT_PUBLIC_DEMO_LOGIN === "1" && process.env.NEXT_PUBLIC_USE_EMULATORS === "1"
  );
}

/** Signs in as the demo account, creating it and its profile the first time (the emulators start empty). */
export async function signInAsDemo(provider: dp.DataProviderV2): Promise<void> {
  const { email, password, username, displayName } = DEMO_ACCOUNT;
  // Sign-in first: the account usually exists, and a failed request is logged by the browser.
  let uid: string;
  try {
    uid = (await provider.signInWithEmail(email, password)).uid;
  } catch (error) {
    if (!(error instanceof dp.DataProviderError && error.code === "invalid-credentials"))
      throw error;
    uid = (await provider.createAccount(email, password)).uid;
  }
  if ((await provider.getUser(uid)) === null) {
    await provider.createUserProfile({
      schemaVersion: 2,
      uid,
      email,
      username,
      displayName,
      createdAt: Date.now(),
    });
  }
}

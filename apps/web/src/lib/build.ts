/** The project's public contact address (the maintainer's choice, 2026-12-06). */
export const CONTACT_EMAIL = "kholodov.alexander1@gmail.com";

/** The public repository. */
export const REPO_URL = "https://github.com/alexanderkholodov1/MuonHub";

/** Set at build time from the git tags (next.config.ts, ADR-010); never typed by hand. */
export const BUILD_VERSION = process.env.NEXT_PUBLIC_BUILD_VERSION ?? "unknown";

/** The commit this build comes from (next.config.ts); "main" when it is not known. */
export const BUILD_COMMIT = process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "main";

/** A link to a file of the repository as it is in this build, so it exists before a merge. */
export function repoFile(path: string): string {
  return `${REPO_URL}/blob/${BUILD_COMMIT}/${path}`;
}

/** The app build (`git describe` at build time), for parameter cards. */
export function appBuild(): string | undefined {
  const v = process.env.NEXT_PUBLIC_BUILD_VERSION;
  return v === undefined || v === "" ? undefined : v;
}

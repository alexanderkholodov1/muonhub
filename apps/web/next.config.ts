/**
 * MuonHub web app (spec 0088). A static export served by Firebase Hosting (ADR-005): no server
 * rendering, no dynamic route segments — entity ids travel as query parameters.
 */
import type { NextConfig } from "next";
import { buildCommit, buildVersion } from "../../scripts/build-version.mjs";

const nextConfig: NextConfig = {
  output: "export",
  transpilePackages: ["@muonhub/ui"],
  reactStrictMode: true,
  // `next dev` would write its own apps/web/AGENTS.md; the agent contract is the repository's AGENTS.md.
  agentRules: false,
  images: { unoptimized: true },
  // Shown in the footer: the release tag, or `git describe` from it (ADR-010). Never typed by hand.
  // The commit pins the public pages' links to the repository's documents of this very build.
  env: { NEXT_PUBLIC_BUILD_VERSION: buildVersion(), NEXT_PUBLIC_BUILD_COMMIT: buildCommit() },
};

export default nextConfig;

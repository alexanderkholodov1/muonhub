/**
 * MuonHub web app (spec 0088). A static export served by Firebase Hosting (ADR-005): no server
 * rendering, no dynamic route segments — entity ids travel as query parameters.
 */
import type { NextConfig } from "next";
import { buildVersion } from "../../scripts/build-version.mjs";

const nextConfig: NextConfig = {
  output: "export",
  transpilePackages: ["@muonhub/ui"],
  reactStrictMode: true,
  images: { unoptimized: true },
  // Shown in the footer: the release tag, or `git describe` from it (ADR-010). Never typed by hand.
  env: { NEXT_PUBLIC_BUILD_VERSION: buildVersion() },
};

export default nextConfig;

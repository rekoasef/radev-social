import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Env: the scripts in package.json load the repo root .env through Node before Next starts.
// In Docker, variables come from the container.
const nextConfig: NextConfig = {
  // The panel walkthrough (e2e/) runs its own `next dev` in another folder, so it does not collide
  // with `pnpm dev` (Next allows one per folder).
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Self-contained server for the Docker image (apps/web/.next/standalone).
  output: "standalone",
  // Trace from the monorepo root so workspace packages end up in the standalone output.
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  // Workspace packages export TypeScript source; Next compiles them.
  transpilePackages: [
    "@radev/core",
    "@radev/db",
    "@radev/publishers",
    "@radev/slides",
    "@radev/video",
  ],
  // Loaded from node_modules at runtime rather than bundled (it talks to Postgres through pg).
  serverExternalPackages: ["pg-boss"],
  experimental: {
    // Brand assets go up to 5 MB (packages/core, MAX_ASSET_BYTES) plus the rest of the form.
    serverActions: { bodySizeLimit: "6mb" },
    // The proxy cuts bodies at 10 MB by default: the operator's recording goes up to 40 MB.
    proxyClientMaxBodySize: "42mb",
  },
};

export default nextConfig;

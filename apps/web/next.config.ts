import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

// Monorepo root (npm workspaces): apps/web imports packages/sdk and 00_GOVERNANCE JSON,
// so serverless output tracing must start two levels up.
const MONOREPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const config: NextConfig = {
  transpilePackages: ["@aegis/sdk"],
  allowedDevOrigins: ["*.e2b.app"],
  experimental: { cpus: 2 },
  outputFileTracingRoot: MONOREPO_ROOT,
  turbopack: { root: MONOREPO_ROOT },
  // /api/receipts reads the committed receipts file at runtime; public/ is served from the
  // CDN on Vercel, so include it in the function bundle explicitly.
  outputFileTracingIncludes: {
    "/api/receipts": ["./public/devnet-receipts.json"],
  },
};

export default config;

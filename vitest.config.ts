// Node >= 22.12 (package.json engines) ships Map.groupBy/Object.groupBy natively,
// so the Node 20 polyfill Tray 1 carried is no longer needed.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "vitest/config";

const ROOT = import.meta.dirname;
// LiteSVM loads a real SBF binary. Prefer a fresh `anchor build` output (Gate 2
// builds it first); otherwise fall back to the committed release artifact, whose
// SHA-256 is pinned to tray1.complete.json by tests/unit/release-artifacts.test.ts.
const FRESH_SO = join(ROOT, "target/deploy/aegis_guard.so");
const RELEASE_SO = join(ROOT, "verification/program/aegis_guard.so");
const PROGRAM_SO = process.env["AEGIS_PROGRAM_SO"] ?? (existsSync(FRESH_SO) ? FRESH_SO : RELEASE_SO);

/**
 * Unified, hermetic suite (Gate 2). Two projects:
 *  - protocol: Tray 1 SDK/program tests (node, LiteSVM)
 *  - web:      Tray 2 terminal tests (jsdom, LiteSVM parity)
 * The Devnet integration suite needs network + the deployer key and rewrites
 * 01_TRAY1_PROTOCOL/devnet-receipts.json, so it lives in
 * vitest.integration.config.ts (`npm run test:integration`).
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "protocol",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
          env: { AEGIS_PROGRAM_SO: PROGRAM_SO },
          testTimeout: 120_000,
          hookTimeout: 180_000,
        },
      },
      {
        // Root tsconfig.json is the Tray 1 (NodeNext, no JSX) project, so tell the
        // transformer explicitly that Tray 2 tests use the automatic JSX runtime.
        esbuild: { jsx: "automatic" },
        test: {
          name: "web",
          environment: "jsdom",
          include: ["tests/*.test.{ts,tsx}"],
          restoreMocks: true,
        },
      },
    ],
  },
});

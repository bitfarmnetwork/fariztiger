import { defineConfig } from "vitest/config";

// Devnet integration suite — requires Devnet RPC access and the deployer keypair
// (AEGIS_DEPLOYER_KEYPAIR, default ~/.aegis/keys/devnet-deployer.json). It re-reads
// every receipt with getTransaction and rewrites 01_TRAY1_PROTOCOL/devnet-receipts.json,
// so it is intentionally NOT part of the hermetic Gate 2 suite.
export default defineConfig({
  test: {
    name: "devnet",
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 300_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});

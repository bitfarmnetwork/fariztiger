/**
 * Devnet integration test — runs the REAL guard lifecycle against Solana
 * Devnet through `scripts/prove-devnet.ts` and asserts the recorded receipts.
 *
 * First run: executes the full fresh flow (initialize → observe → refusals →
 * protective stop → pause → kill switch), writing
 * `01_TRAY1_PROTOCOL/devnet-receipts.json`.
 * Later runs: the mandate is terminal (kill switch), so the flow re-verifies
 * every recorded signature on-chain with getTransaction instead.
 *
 * No mocks, no skips — every assertion is against data read from devnet.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { runDevnetProofs } from "../../scripts/prove-devnet.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const RECEIPTS_PATH = join(REPO_ROOT, "01_TRAY1_PROTOCOL", "devnet-receipts.json");

interface Proof {
  name: string;
  signature: string | null;
  slot: number | null;
  blockTimeUtc: string | null;
  explorer: string | null;
  expect: { success: boolean; errorCode?: number; errorName?: string };
  observed: { status: string; errorCode?: number; errorName?: string };
  status: string;
}

interface Receipts {
  cluster: string;
  programId: string;
  deploySignature: string | null;
  idlSha256: string;
  anchorVersion: string;
  protocolVersion?: string;
  status: string;
  proofs: Proof[];
}

function proofNamed(proofs: Proof[], name: string): Proof {
  const found = proofs.find((p) => p.name === name);
  expect(found, `proof "${name}" missing from receipts`).toBeDefined();
  return found as Proof;
}

describe("devnet proof flow", () => {
  it(
    "runs or re-verifies the full guard lifecycle on Solana Devnet",
    { timeout: 300_000 },
    async () => {
      await runDevnetProofs();

      expect(existsSync(RECEIPTS_PATH)).toBe(true);
      const receipts = JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as Receipts;

      expect(receipts.cluster).toBe("devnet");
      expect(receipts.programId).toBe("HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E");
      expect(receipts.status).toBe("complete");
      expect(receipts.idlSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(receipts.anchorVersion).toBe("1.2.1");
      expect(receipts.protocolVersion).toBe("1.0.1");
      // Deploy ran on devnet in this session — signature must exist.
      expect(receipts.deploySignature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,88}$/);

      // Every proof confirmed on-chain with its expected outcome.
      expect(receipts.proofs.length).toBeGreaterThanOrEqual(25);
      for (const proof of receipts.proofs) {
        expect(proof.status, `${proof.name} not confirmed`).toBe("confirmed");
        expect(proof.signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,88}$/);
        expect(proof.slot).toBeGreaterThan(0);
        expect(proof.explorer).toContain("https://solscan.io/tx/");
        expect(proof.explorer).toContain("cluster=devnet");
        expect(proof.blockTimeUtc).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      }

      // Core instruction coverage — successes.
      for (const name of [
        "initialize_mandate",
        "update_oracle_bounds_wide_window",
        "open_guarded_position",
        "trigger_observe",
        "update_oracle_bounds_tight_conf",
        "open_guarded_position_for_stop",
        "update_oracle_bounds_restore",
        "trigger_protective_stop",
        "set_pause_on",
        "set_pause_off",
        "kill_switch_revoke",
        "emergency_close_position",
        "open_binary_hedge",
        "open_binary_hedge_second",
        "settle_after_expiry",
      ]) {
        const proof = proofNamed(receipts.proofs, name);
        expect(proof.expect.success).toBe(true);
        expect(proof.observed.status).toBe("success");
      }

      // Refused-by-design proofs carry their ACTUAL on-chain error codes.
      const refusals: Array<[string, number, string]> = [
        ["trigger_stale_refused", 6001, "StaleOracleRefused"],
        ["trigger_wide_confidence_refused", 6002, "WideConfidenceRefused"],
        ["trigger_feed_mismatch_refused", 6004, "OracleFeedMismatch"],
        ["trigger_position_not_active_refused", 6010, "PositionNotActive"],
        ["open_while_paused_refused", 6005, "ProtocolHalted"],
        ["open_after_revoke_refused", 6005, "ProtocolHalted"],
        ["set_pause_after_revoke_refused", 6012, "AlreadyRevoked"],
        ["settle_before_expiry_refused", 6014, "BinaryNotExpired"],
        ["settle_stale_refused", 6001, "StaleOracleRefused"],
        ["settle_feed_mismatch_refused", 6004, "OracleFeedMismatch"],
      ];
      for (const [name, code, errorName] of refusals) {
        const proof = proofNamed(receipts.proofs, name);
        expect(proof.expect.success).toBe(false);
        expect(proof.expect.errorCode).toBe(code);
        expect(proof.observed.errorCode).toBe(code);
        expect(proof.observed.errorName).toBe(errorName);
      }
      // 6002 on the binary settle path is recorded when a fresh >100 bps
      // SOL/USD account existed on devnet; otherwise cargo tests cover it.
      const wideSettle = receipts.proofs.find(
        (p) => p.name === "settle_wide_conf_refused",
      );
      if (wideSettle) {
        expect(wideSettle.observed.errorCode).toBe(6002);
        expect(wideSettle.observed.errorName).toBe("WideConfidenceRefused");
      }
    },
  );

  it(
    "re-verifies every receipt signature on-chain (second pass)",
    { timeout: 180_000 },
    async () => {
      // The lifecycle is terminal after the kill switch — this pass reads each
      // recorded signature back with getTransaction and re-checks the errors.
      await runDevnetProofs({ forceVerify: true });
      const receipts = JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as Receipts;
      expect(receipts.status).toBe("complete");
      expect(receipts.proofs.every((p) => p.status === "confirmed")).toBe(true);
    },
  );
});

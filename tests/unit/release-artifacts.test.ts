/**
 * Release-artifact pinning (Tray 3). Every artifact the terminal and the README
 * rely on must hash to the digest Tray 1 recorded in tray1.complete.json, and
 * duplicated copies must stay byte-identical.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const sha256 = (rel: string): string =>
  createHash("sha256").update(readFileSync(join(ROOT, rel))).digest("hex");

interface Tray1Complete {
  protocolVersion: string;
  health: {
    programId: string;
    programSoSha256: string;
    idlSha256: string;
    apiContractSha256: string;
    receiptsSha256: string;
  };
  devnetReceipts: { proofCount: number };
}

const manifest = JSON.parse(
  readFileSync(join(ROOT, "01_TRAY1_PROTOCOL/tray1.complete.json"), "utf8"),
) as Tray1Complete;

describe("release artifacts are pinned to tray1.complete.json", () => {
  it("program binary matches programSoSha256", () => {
    expect(sha256("verification/program/aegis_guard.so")).toBe(manifest.health.programSoSha256);
  });

  it("IDL matches idlSha256", () => {
    expect(sha256("01_TRAY1_PROTOCOL/idl/aegis_guard.json")).toBe(manifest.health.idlSha256);
  });

  it("API contract matches apiContractSha256 and is v1.0.1", () => {
    expect(sha256("00_GOVERNANCE/api-contract.json")).toBe(manifest.health.apiContractSha256);
    const contract = JSON.parse(
      readFileSync(join(ROOT, "00_GOVERNANCE/api-contract.json"), "utf8"),
    ) as { contractVersion: string };
    expect(contract.contractVersion).toBe(manifest.protocolVersion);
  });

  it("receipts match receiptsSha256 and the terminal serves the identical file", () => {
    expect(sha256("01_TRAY1_PROTOCOL/devnet-receipts.json")).toBe(manifest.health.receiptsSha256);
    expect(sha256("apps/web/public/devnet-receipts.json")).toBe(manifest.health.receiptsSha256);
    const receipts = JSON.parse(
      readFileSync(join(ROOT, "01_TRAY1_PROTOCOL/devnet-receipts.json"), "utf8"),
    ) as { programId: string; proofs: unknown[] };
    expect(receipts.programId).toBe(manifest.health.programId);
    expect(receipts.proofs).toHaveLength(manifest.devnetReceipts.proofCount);
  });
});

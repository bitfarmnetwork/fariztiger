// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  receiptCandidates,
  matchesExpected,
} from "../apps/web/src/lib/receipts";
import { parseHermesUpdate } from "../apps/web/src/lib/hermes-server";
import contract from "../00_GOVERNANCE/api-contract.json";
const bytes = readFileSync("apps/web/public/devnet-receipts.json");
const supplied = JSON.parse(bytes.toString());
test("all 26 real supplied proofs parse without turning expected refusals into successes", () => {
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(
    "5016835f4e96225f7b1de24ea72eac9f69c72bd542f71a3b9780af5a575f3050",
  );
  const document = receiptCandidates(supplied, contract.program.programId);
  expect(document.proofs).toHaveLength(26);
  expect(
    document.proofs.every(
      (proof) =>
        proof.sourceStatus === "confirmed" &&
        matchesExpected(proof.expect, proof.sourceObserved),
    ),
  ).toBe(true);
  expect(
    document.proofs.filter((proof) => proof.expect.startsWith("error:")),
  ).toHaveLength(10);
  expect(
    document.proofs.every(
      (proof) => proof.signature.length > 64 && proof.slot > 0,
    ),
  ).toBe(true);
});
test("duplicate real signatures and incomplete expected error codes fail closed", () => {
  expect(() =>
    receiptCandidates(
      { ...supplied, proofs: [supplied.proofs[0], supplied.proofs[0]] },
      contract.program.programId,
    ),
  ).toThrow("Duplicate");
  expect(() =>
    receiptCandidates(
      {
        ...supplied,
        proofs: [{ ...supplied.proofs[5], expect: { success: false } }],
      },
      contract.program.programId,
    ),
  ).toThrow("exact error");
  expect(matchesExpected("error:StaleOracleRefused (6001)", "success")).toBe(
    false,
  );
});
test("receipt IDL hash is exactly the supplied Codama source IDL", () => {
  expect(
    createHash("sha256")
      .update(readFileSync("01_TRAY1_PROTOCOL/idl/aegis_guard.json"))
      .digest("hex"),
  ).toBe(supplied.idlSha256);
});
test("Hermes stream malformed or partial ticks are refused, not mixed with old data", () => {
  expect(() =>
    parseHermesUpdate({}, [{ id: "missing", symbol: "SOL/USD" }]),
  ).toThrow();
  expect(() =>
    parseHermesUpdate({ parsed: [] }, [{ id: "missing", symbol: "SOL/USD" }]),
  ).toThrow("Missing");
});

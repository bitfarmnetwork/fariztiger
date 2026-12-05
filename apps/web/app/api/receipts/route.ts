import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { createSolanaRpc, signature } from "@solana/kit";
import { json, rpcUrl, wire } from "../../../src/lib/server";
import { ensureError } from "../../../src/lib/errors";
import {
  matchesExpected,
  receiptCandidates,
  type ReceiptProof,
} from "../../../src/lib/receipts";
import { AEGIS_GUARD_PROGRAM_ADDRESS } from "../../../../../packages/sdk/lib/config/addresses";
import contract from "../../../../../00_GOVERNANCE/api-contract.json";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const CACHE_MS = 300_000;
interface CheckedProof extends ReceiptProof {
  verified: boolean;
  verificationStatus: string;
  observed: string;
  explorer: string;
  verifiedAtUtc: string | null;
  rpcSlot: number | null;
}
interface ReplayResponse {
  status: string;
  proofs: Array<CheckedProof>;
  proofCount: number;
  verifiedCount: number;
  programId: string;
  cluster: "devnet";
  sourceSha256: string;
  sourceGeneratedAtUtc: string;
  deploySignature: string | null;
  idlSha256: string;
  checkedAtUtc: string;
}
let cached: { key: string; expires: number; value: ReplayResponse } | null =
  null;
let pending: Promise<ReplayResponse> | null = null;
async function receiptText(): Promise<string> {
  try {
    return await readFile(
      path.join(process.cwd(), "apps/web/public/devnet-receipts.json"),
      "utf8",
    );
  } catch (error: unknown) {
    if (ensureError(error).message.includes("ENOENT"))
      return readFile(
        path.join(process.cwd(), "public/devnet-receipts.json"),
        "utf8",
      );
    throw error;
  }
}
async function verifyDocument(
  text: string,
  sourceSha256: string,
): Promise<ReplayResponse> {
  const receipt = receiptCandidates(
    JSON.parse(text),
    AEGIS_GUARD_PROGRAM_ADDRESS,
  );
  let rpc: ReturnType<typeof createSolanaRpc> | null = null;
  let setupError: string | null = null;
  try {
    rpc = createSolanaRpc(await rpcUrl());
  } catch (error: unknown) {
    setupError = ensureError(error).message;
  }
  const proofs: Array<CheckedProof> = [];
  // Public Devnet limits getTransaction to roughly 10 calls / 10 seconds.
  // Serial pacing keeps a full replay below that limit; cached checks avoid re-bursts.
  for (let start = 0; start < receipt.proofs.length; start += 1) {
    if (start > 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 1200));
    const batch = await Promise.all(
      receipt.proofs
        .slice(start, start + 1)
        .map(async (proof): Promise<CheckedProof> => {
          const base: CheckedProof = {
            ...proof,
            verified: false,
            verificationStatus: "pending",
            observed: "pending",
            explorer: proof.signature
              ? `https://solscan.io/tx/${proof.signature}?cluster=devnet`
              : "",
            verifiedAtUtc: null,
            rpcSlot: null,
          };
          if (!proof.signature) return base;
          if (!rpc)
            return {
              ...base,
              verificationStatus: "rpc_unavailable",
              observed: setupError ?? "RPC not configured",
            };
          try {
            const transaction = await rpc
              .getTransaction(signature(proof.signature), {
                encoding: "json",
                maxSupportedTransactionVersion: 1,
                commitment: "confirmed",
              })
              .send({ abortSignal: AbortSignal.timeout(5000) });
            if (!transaction)
              return {
                ...base,
                verificationStatus: "not_found",
                observed: "Transaction unavailable from this RPC",
              };
            const error = transaction.meta?.err;
            const custom =
              error && typeof error === "object" && "InstructionError" in error
                ? error.InstructionError[1]
                : null;
            const customNumber =
              custom && typeof custom === "object" && "Custom" in custom
                ? Number(custom.Custom)
                : null;
            const named =
              contract.errorCodes.program.find(
                (code) => code.number === customNumber,
              ) ??
              contract.errorCodes.anchorConstraint.find(
                (code) => code.number === customNumber,
              );
            const observed = error
              ? `error:${named?.name ?? JSON.stringify(wire(error))}${customNumber === null ? "" : ` (${customNumber})`}`
              : "success";
            const message = transaction.transaction.message;
            const programPresent = message.instructions.some(
              (instruction) =>
                message.accountKeys[instruction.programIdIndex] ===
                AEGIS_GUARD_PROGRAM_ADDRESS,
            );
            const failingProgramMatches =
              !error ||
              (typeof error === "object" &&
                "InstructionError" in error &&
                message.accountKeys[
                  message.instructions[Number(error.InstructionError[0])]
                    ?.programIdIndex
                ] === AEGIS_GUARD_PROGRAM_ADDRESS);
            const logs = transaction.meta?.logMessages ?? [];
            const invoked = logs.some(
              (line) =>
                line === `Program ${AEGIS_GUARD_PROGRAM_ADDRESS} invoke [1]`,
            );
            const slotMatches = Number(transaction.slot) === proof.slot;
            const verified = Boolean(
              transaction.meta &&
              programPresent &&
              invoked &&
              failingProgramMatches &&
              slotMatches &&
              matchesExpected(proof.expect, observed),
            );
            return {
              ...base,
              verified,
              verificationStatus: verified ? "rpc_verified" : "mismatch",
              observed,
              rpcSlot: Number(transaction.slot),
              verifiedAtUtc: new Date().toISOString(),
            };
          } catch (error: unknown) {
            const message = ensureError(error).message;
            return {
              ...base,
              verificationStatus: "rpc_unavailable",
              observed: /429|8100002/.test(message)
                ? "Devnet RPC rate-limited or unavailable; supplied receipt is not reverified"
                : message,
            };
          }
        }),
    );
    proofs.push(...batch);
  }
  const verifiedCount = proofs.filter((proof) => proof.verified).length;
  return {
    status:
      proofs.length > 0 && verifiedCount === proofs.length
        ? "VERIFIED_DEVNET_REPLAY"
        : verifiedCount > 0
          ? "PARTIAL_VERIFICATION"
          : "RECEIPTS_LOADED_RECHECK_PENDING",
    proofs,
    proofCount: proofs.length,
    verifiedCount,
    programId: receipt.programId,
    cluster: receipt.cluster,
    sourceSha256,
    sourceGeneratedAtUtc: receipt.generatedAtUtc,
    deploySignature: receipt.deploySignature,
    idlSha256: receipt.idlSha256,
    checkedAtUtc: new Date().toISOString(),
  };
}
export async function GET() {
  try {
    const text = await receiptText();
    const key = createHash("sha256").update(text).digest("hex");
    if (cached && cached.key === key && cached.expires > Date.now())
      return json(cached.value);
    if (!pending) pending = verifyDocument(text, key);
    try {
      const value = await pending;
      cached = { key, expires: Date.now() + CACHE_MS, value };
      return json(value);
    } finally {
      pending = null;
    }
  } catch (error: unknown) {
    return json({
      status: "PENDING_DEVNET_RECEIPT",
      proofs: [],
      proofCount: 0,
      verifiedCount: 0,
      reason: ensureError(error).message,
    });
  }
}

/**
 * prove-devnet.ts — run the AEGIS guard flow against REAL Solana Devnet and
 * record verifiable receipts into `01_TRAY1_PROTOCOL/devnet-receipts.json`.
 *
 * Oracle accounts are REAL Pyth `PriceUpdateV2` accounts written by the Pyth
 * receiver program on devnet (discovered via getProgramAccounts) — no data is
 * ever crafted or fabricated. Every proof comes from a real confirmed
 * transaction read back with getTransaction; refused-by-design proofs record
 * their actual on-chain error code. Anything not executed is status "pending".
 *
 * Modes:
 *  - fresh:  mandate not yet initialized → full lifecycle (init … kill switch)
 *  - verify: mandate already revoked     → re-fetch every receipt signature
 *            on-chain and assert it still matches (no new transactions)
 *
 * Usage:  npx tsx scripts/prove-devnet.ts [--verify]
 * Env:    AEGIS_DEPLOYER_KEYPAIR (default ~/.aegis/keys/devnet-deployer.json)
 *         AEGIS_DEPLOY_SIG       (optional deploy signature if already deployed)
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  appendTransactionMessageInstructions,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  createKeyPairSignerFromBytes,
  getBase58Decoder,
  getBase64Decoder,
  getSignatureFromTransaction,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Signature,
} from "@solana/kit";

import {
  AEGIS_GUARD_PROGRAM_ADDRESS,
  AegisClient,
  DEVNET_RPC_URL,
  PYTH_RECEIVER_ADDRESS,
  PYTH_SOL_USD_FEED_ID_HEX,
  findBinaryHedgePda,
  findPositionPda,
  getEmergencyClosePositionInstructionAsync,
  getInitializeMandateInstructionAsync,
  getKillSwitchRevokeInstructionAsync,
  getOpenBinaryHedgeInstructionAsync,
  getOpenGuardedPositionInstructionAsync,
  getSetPauseInstructionAsync,
  getSettleBinaryHedgeInstructionAsync,
  getTriggerEmberGuardOrHedgeInstructionAsync,
  getUpdateOracleBoundsInstructionAsync,
  generated,
} from "../packages/sdk/src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const RECEIPTS_PATH = join(REPO_ROOT, "01_TRAY1_PROTOCOL", "devnet-receipts.json");
const DEPLOYER_KEYPAIR_PATH =
  process.env.AEGIS_DEPLOYER_KEYPAIR ?? join(homedir(), ".aegis/keys/devnet-deployer.json");

const PROGRAM_ID = AEGIS_GUARD_PROGRAM_ADDRESS;
const RECEIVER_ID = PYTH_RECEIVER_ADDRESS;
const FEED_ID_HEX = PYTH_SOL_USD_FEED_ID_HEX;

/** Oracle bound window used for most proofs (max allowed by the program). */
const AGE_BOUND = 3_600n;
/** Candidate non-SOL feed ids for the mismatch proof (devnet-active feeds). */
const OTHER_FEED_HEX = [
  "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2",
  "05e7c9b556df67e455c52ea2d31658744e3f4ade60db7dab887008844f2ae472",
];

type ProofStatus = "confirmed" | "error" | "pending";

interface DevnetProof {
  name: string;
  signature: string | null;
  slot: number | null;
  blockTimeUtc: string | null;
  explorer: string | null;
  expect: { success: boolean; errorCode?: number; errorName?: string };
  observed: {
    status: "success" | "error" | "not_found";
    errorCode?: number;
    errorName?: string;
    logs?: string[];
  };
  status: ProofStatus;
}

interface DevnetReceipts {
  cluster: "devnet";
  programId: string;
  deploySignature: string | null;
  idlSha256: string;
  anchorVersion: string;
  /** Protocol contract version this receipt set was produced against. */
  protocolVersion?: string;
  gitCommit: string | null;
  generatedAtUtc: string;
  status: "complete" | "partial" | "pending";
  proofs: DevnetProof[];
}

interface OracleAccount {
  address: Address;
  priceRaw: bigint;
  confRaw: bigint;
  exponent: number;
  publishTime: bigint;
  ageSeconds: number;
  confBps: number;
  priceScaled: bigint;
}

const ERROR_NAMES: Record<number, string> = {
  6000: "MathOverflow",
  6001: "StaleOracleRefused",
  6002: "WideConfidenceRefused",
  6003: "InvalidOraclePrice",
  6004: "OracleFeedMismatch",
  6005: "ProtocolHalted",
  6006: "ZeroAmount",
  6007: "InvalidStopLoss",
  6008: "InvalidParameter",
  6009: "DailyLossLimitExceeded",
  6010: "PositionNotActive",
  6011: "CastOverflow",
  6012: "AlreadyRevoked",
  6013: "Unauthorized",
  6014: "BinaryNotExpired",
  6015: "BinaryAlreadySettled",
  6016: "BinaryExpired",
};

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function readLe(buf: Uint8Array, off: number, bytes: number, signed: boolean): bigint {
  let v = 0n;
  for (let i = bytes - 1; i >= 0; i -= 1) {
    v = (v << 8n) | BigInt(buf[off + i] ?? 0);
  }
  if (signed && v >= 1n << BigInt(bytes * 8 - 1)) {
    v -= 1n << BigInt(bytes * 8);
  }
  return v;
}

function nowUtc(seconds: unknown): string | null {
  if (seconds === null || seconds === undefined) return null;
  return new Date(Number(seconds) * 1000).toISOString();
}

function extractCustomCode(err: unknown): { code: number; raw: string } | null {
  const anyErr = err as {
    message?: string;
    context?: {
      programError?: { code?: number | string };
      logs?: string[];
    };
  };
  const logs = Array.isArray(anyErr?.context?.logs) ? anyErr.context.logs : [];
  const raw = [anyErr?.message ?? String(err), ...logs, String(err)].join("\n");
  const programError = anyErr?.context?.programError;
  if (programError && typeof programError.code === "number") {
    return { code: programError.code, raw };
  }
  // Anchor emits "Error Number: 6001" alongside "Error Code: StaleOracleRefused".
  const errNum = /Error Number:\s*(\d+)/.exec(raw);
  if (errNum) return { code: Number(errNum[1]), raw };
  const hex = /custom program error: 0x([0-9a-fA-F]+)/.exec(raw);
  if (hex) return { code: Number.parseInt(hex[1] ?? "0", 16), raw };
  const dec = /"Custom"\s*,\s*(\d+)|Custom\((\d+)\)/.exec(raw);
  if (dec) return { code: Number(dec[1] ?? dec[2] ?? "0"), raw };
  return null;
}

/**
 * Devnet free tier rate-limits aggressively (HTTP 429 with Retry-After).
 * Every RPC call goes through this retry wrapper.
 */
async function withRetry<T>(label: string, fn: () => Promise<T>, tries = 6): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const status = (e as { context?: { statusCode?: number } })?.context?.statusCode;
      const isRate = status === 429 || /429|Too Many Requests/i.test(String(e));
      if (!isRate) throw e;
      const waitMs = 10_000 * (attempt + 1);
      console.warn(
        `  ⏳ ${label} rate-limited — waiting ${waitMs / 1000}s (attempt ${attempt + 1}/${tries})`,
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

export async function runDevnetProofs(
  opts: { forceVerify?: boolean } = {},
): Promise<void> {
  const verifyOnly = opts.forceVerify ?? process.argv.includes("--verify");
  const rpc = createSolanaRpc(DEVNET_RPC_URL);
  const rpcSubs = createSolanaRpcSubscriptions(DEVNET_RPC_URL.replace(/^http/, "ws"));
  void rpcSubs;

  if (!existsSync(DEPLOYER_KEYPAIR_PATH)) {
    throw new Error(`deployer keypair missing: ${DEPLOYER_KEYPAIR_PATH}`);
  }
  const secret = Uint8Array.from(
    JSON.parse(readFileSync(DEPLOYER_KEYPAIR_PATH, "utf8")) as number[],
  );
  const deployer = await createKeyPairSignerFromBytes(secret);
  const client = new AegisClient({ rpcUrl: DEVNET_RPC_URL, payer: deployer });

  // --- program deployed? ---------------------------------------------------
  const programAccount = await withRetry("getAccountInfo(program)", () =>
    rpc.getAccountInfo(PROGRAM_ID, { encoding: "base64", commitment: "confirmed" }).send(),
  );
  let deploySignature: string | null = process.env.AEGIS_DEPLOY_SIG ?? null;
  if (!programAccount.value) {
    if (verifyOnly) throw new Error("program not deployed — cannot verify");
    console.log("program not found on devnet — deploying…");
    const soPath = join(REPO_ROOT, "target/deploy/aegis_guard.so");
    const keypairPath = join(REPO_ROOT, "target/deploy/aegis_guard-keypair.json");
    if (!existsSync(soPath)) throw new Error(`missing ${soPath} — run NO_DNA=1 anchor build`);
    const out = execSync(
      [
        `NO_DNA=1 solana program deploy`,
        `--url devnet`,
        `--keypair "${DEPLOYER_KEYPAIR_PATH}"`,
        `--program-id "${keypairPath}"`,
        `"${soPath}"`,
      ].join(" "),
      { encoding: "utf8", env: process.env, cwd: REPO_ROOT },
    );
    const m = /Signature:\s*([1-9A-HJ-NP-Za-km-z]{32,88})/.exec(out);
    deploySignature = m?.[1] ?? null;
    console.log(`deployed — signature ${deploySignature}`);
  } else {
    console.log("program already deployed on devnet");
  }

  const idlPath = join(REPO_ROOT, "target/idl/aegis_guard.json");
  const idlSha256 = existsSync(idlPath)
    ? createHash("sha256").update(readFileSync(idlPath)).digest("hex")
    : "0".repeat(64);
  let gitCommit: string | null = null;
  try {
    gitCommit = execSync("git rev-parse HEAD", {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    gitCommit = null;
  }

  const proofs: DevnetProof[] = [];

  /** Sign, send, poll getTransaction — works for succeeding AND failing txs. */
  async function sendForReceipt(
    name: string,
    buildIx: () => Promise<import("@solana/kit").Instruction>,
    expect: DevnetProof["expect"],
  ): Promise<DevnetProof> {
    const ix = await buildIx();
    const latest = await withRetry("getLatestBlockhash", () =>
      rpc.getLatestBlockhash({ commitment: "confirmed" }).send(),
    );
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(deployer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latest.value, m),
      (m) => appendTransactionMessageInstructions([ix], m),
    );
    const signed = await signTransactionMessageWithSigners(message);
    const signature = getSignatureFromTransaction(signed);
    let sendErr: unknown = null;
    try {
      const wire = getBase64Decoder().decode(getTransactionEncoder().encode(signed)) as never;
      await withRetry("sendTransaction", () =>
        rpc
          .sendTransaction(wire, {
            preflightCommitment: "confirmed",
            encoding: "base64",
            // Refusal proofs must LAND as failed transactions (preflight would
            // reject them before they ever reach the chain).
            ...(expect.success ? {} : { skipPreflight: true }),
          })
          .send(),
      );
    } catch (e) {
      sendErr = e;
    }

    let tx: Awaited<ReturnType<ReturnType<typeof rpc.getTransaction>["send"]>> = null;
    for (let i = 0; i < 30; i += 1) {
      const res = await withRetry("getTransaction(poll)", () =>
        rpc
          .getTransaction(signature, {
            commitment: "confirmed",
            encoding: "json",
            maxSupportedTransactionVersion: 0,
          })
          .send(),
      );
      if (res) {
        tx = res;
        break;
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }

    const explorer = `https://solscan.io/tx/${signature}?cluster=devnet`;
    if (!tx) {
      const errCode = sendErr ? extractCustomCode(sendErr) : null;
      return {
        name,
        signature,
        slot: null,
        blockTimeUtc: null,
        explorer,
        expect,
        observed: errCode
          ? {
              status: "error",
              errorCode: errCode.code,
              errorName: ERROR_NAMES[errCode.code] ?? `Custom(${errCode.code})`,
            }
          : { status: "not_found" },
        status: "pending",
      };
    }

    const meta = tx.meta;
    const slot = Number(tx.slot);
    const blockTime = nowUtc(tx.blockTime);
    const logs = [...(meta?.logMessages ?? [])];

    if (meta && meta.err === null) {
      return {
        name,
        signature,
        slot,
        blockTimeUtc: blockTime,
        explorer,
        expect,
        observed: { status: "success", logs },
        status: expect.success ? "confirmed" : "error",
      };
    }

    const codeLog = logs.find((l: string) => l.includes("custom program error: 0x"));
    const codeHex = codeLog ? /0x([0-9a-fA-F]+)/.exec(codeLog)?.[1] : null;
    const code = codeHex
      ? Number.parseInt(codeHex, 16)
      : extractCustomCode(meta?.err)?.code ?? null;
    return {
      name,
      signature,
      slot,
      blockTimeUtc: blockTime,
      explorer,
      expect,
      observed: {
        status: "error",
        errorCode: code ?? undefined,
        errorName: code !== null ? (ERROR_NAMES[code] ?? `Custom(${code})`) : undefined,
        logs,
      },
      status: !expect.success && code === expect.errorCode ? "confirmed" : "error",
    };
  }

  function assertProof(p: DevnetProof): void {
    const ok =
      p.status === "confirmed" &&
      (p.expect.success
        ? p.observed.status === "success"
        : p.observed.errorCode === p.expect.errorCode);
    if (!ok) {
      throw new Error(
        `proof ${p.name} FAILED: expect=${JSON.stringify(p.expect)} observed=${JSON.stringify({
          status: p.observed.status,
          errorCode: p.observed.errorCode,
        })} signature=${p.signature}`,
      );
    }
    proofs.push(p);
    console.log(
      `  ✓ ${p.name} → ${p.observed.status}${
        p.observed.errorCode !== undefined
          ? ` (${p.observed.errorCode} ${p.observed.errorName ?? ""})`
          : ""
      }  ${p.signature}`,
    );
  }

  const mandateAddress = await client.mandateAddress();
  const mandateInfo = await withRetry("getAccountInfo(mandate)", () =>
    rpc.getAccountInfo(mandateAddress, { encoding: "base64", commitment: "confirmed" }).send(),
  );

  // ---- VERIFY MODE --------------------------------------------------------
  if (mandateInfo.value && verifyOnly) {
    console.log("verify mode: re-fetching recorded receipts on-chain…");
    const existing = JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as DevnetReceipts;
    for (const proof of existing.proofs) {
      if (!proof.signature) {
        proofs.push({ ...proof, status: "pending" });
        continue;
      }
      const tx = await withRetry("getTransaction(verify)", () =>
        rpc
          .getTransaction(proof.signature as Signature, {
            commitment: "confirmed",
            encoding: "json",
            maxSupportedTransactionVersion: 0,
          })
          .send(),
      );
      if (!tx) {
        proofs.push({ ...proof, observed: { status: "not_found" }, status: "pending" });
        continue;
      }
      const err = tx.meta?.err;
      const logs = [...(tx.meta?.logMessages ?? [])];
      if (err === null || err === undefined) {
        proofs.push({
          ...proof,
          slot: Number(tx.slot),
          blockTimeUtc: nowUtc(tx.blockTime),
          observed: { status: "success", logs },
          status: proof.expect.success ? "confirmed" : "error",
        });
      } else {
        const codeLog = logs.find((l: string) => l.includes("custom program error: 0x"));
        const codeHex = codeLog ? /0x([0-9a-fA-F]+)/.exec(codeLog)?.[1] : null;
        const code = codeHex ? Number.parseInt(codeHex, 16) : undefined;
        proofs.push({
          ...proof,
          slot: Number(tx.slot),
          blockTimeUtc: nowUtc(tx.blockTime),
          observed: {
            status: "error",
            errorCode: code,
            errorName: code !== undefined ? (ERROR_NAMES[code] ?? `Custom(${code})`) : undefined,
            logs,
          },
          status:
            !proof.expect.success && code === proof.expect.errorCode ? "confirmed" : "error",
        });
      }
      const last = proofs[proofs.length - 1]!;
      console.log(
        `  ↻ ${last.name} → ${last.status}${last.observed.errorCode !== undefined ? ` (${last.observed.errorCode})` : ""}`,
      );
    }
    const failed = proofs.filter((p) => p.status !== "confirmed");
    const receipt: DevnetReceipts = {
      ...existing,
      proofs,
      generatedAtUtc: new Date().toISOString(),
      status:
        failed.length === 0
          ? "complete"
          : proofs.some((p) => p.status === "confirmed")
            ? "partial"
            : "pending",
      gitCommit,
      idlSha256,
    };
    mkdirSync(dirname(RECEIPTS_PATH), { recursive: true });
    writeFileSync(RECEIPTS_PATH, `${JSON.stringify(receipt, null, 2)}\n`);
    console.log(`receipts → ${RECEIPTS_PATH} (${receipt.status})`);
    if (failed.length > 0) {
      throw new Error(`${failed.length} proof(s) not confirmed on-chain`);
    }
    return;
  }

  if (verifyOnly) throw new Error("mandate missing — nothing to verify");

  /**
   * Resume support: the first run of this session confirmed these four proofs
   * on-chain before a rate-limit abort — signatures below are re-read with
   * getTransaction (never trusted blindly) and the flow continues from the
   * stale-oracle proof.
   */
  interface ResumeEntry {
    name: string;
    signature: string;
    expect: DevnetProof["expect"];
  }
  /** Every proof already confirmed on-chain in this session (re-read, never trusted). */
  const RESUME_PROOFS: ResumeEntry[] = [
    { name: "initialize_mandate", signature: "4yKugh2vq7SFJiTTC7JhuMFu6VzQg4XZN5FFGP5dQX5od3Nqfw8YfSBeL5CLuEqkzBUKKinVd32rhteZgDqfBnZ2", expect: { success: true } },
    { name: "update_oracle_bounds_wide_window", signature: "4UzUqGhvSaQrMmBPQWw6i4XbxemvNTXK8b3G6JaXkG8CKyivYsdes6WzBVHCXEy1v5mPEMibLeC5zKcg9FHuAhdP", expect: { success: true } },
    { name: "open_guarded_position", signature: "4rfszVbdGEc9CGS74X9PGLMve6EkGdBHnztMqZLJjYjHmYcQpCvYvfrHcnT5LgXjANE7Rf6xtS6MtLg9GUw7e6UD", expect: { success: true } },
    { name: "trigger_observe", signature: "ZTk2r4iBiRQ2eCdi5zeP1rqv1rrdEiyfqLkVBPZmkVvqNjcFQnsbYvwT8dqnd2T1D9JFo6hfnuGGFXsQtS4ho26", expect: { success: true } },
    { name: "trigger_observe_again", signature: "5ier1y93FJ2wnVwH2oqqxq68iuikw6QfqDUbEWzE1186PBc4g1WZPqy4WSwPvfAi7qfLnwp9DNDdCpYo5dcpN2yU", expect: { success: true } },
    { name: "trigger_stale_refused", signature: "36WFdpPE6N9xdxHH28yAf9SiyLwkHMkknEvmpzqmE561eCnRP52Aj9X6cKWwww4DUfvNskSaWsnwFALcW47ea8CT", expect: { success: false, errorCode: 6001, errorName: "StaleOracleRefused" } },
    { name: "trigger_feed_mismatch_refused", signature: "fPjdfkyU4fM4xhLprwGUxUEN66JDxRcnmeGJ21WLMJcZeEPW9tZa4CrFuzETjerDZPRz8vLZL3rWuPK3WtmP5UB", expect: { success: false, errorCode: 6004, errorName: "OracleFeedMismatch" } },
    { name: "update_oracle_bounds_tight_conf", signature: "3m15dDDmqepTmH9H8AJYbCdsYRPDF33we1g56qk81t9CieRnKxDqVof52ua5NCeZVw5BSin4oESPBsP3ND5NWB8j", expect: { success: true } },
    { name: "trigger_wide_confidence_refused", signature: "2fzDTUb3WpqSNPA7vpZ1JSEWNv3KZ8axQCBnPNVX4d5n9TAjMH4tz1ZPjsGbMh6eka1ipRZmhVaiLvWHBDkCXu7P", expect: { success: false, errorCode: 6002, errorName: "WideConfidenceRefused" } },
    { name: "open_guarded_position_for_stop", signature: "3znETyJwjYzTHpEbeMvyPJ8Za4AQ8HtpbyjGyN6XjPQGnMrkp3vgDb1wb8Bh8hLEL2NFzYsgTVntFAEZ2ycBbghm", expect: { success: true } },
    { name: "update_oracle_bounds_restore", signature: "3mmFx1REFCF1bG9cWwW99QG2j4GvJsHZ8B57hNEvAQH2Q7dg2ocD2Nyv7816Fhve5ykXpBrkXwubvYRXEon1GdBy", expect: { success: true } },
    { name: "trigger_protective_stop", signature: "24bLWL8QgcAj7fF48KJAnw6F3JGruHxUo88dg1b2Ki1o8HvRxo7BsenBpQ937LMnUNdGnNsZABKGrwwvrV6oHPq9", expect: { success: true } },
    { name: "trigger_position_not_active_refused", signature: "28SxdEmRbfCcpmXqoyvTdW7ntnQrTmEape5d16tMb7HgXLcdff7RMvQmHLFHH2WqHN6MVqER4HRi79bRRH5umgJE", expect: { success: false, errorCode: 6010, errorName: "PositionNotActive" } },
    { name: "set_pause_on", signature: "5N8KERHRFS5bUVZNp94sZZwgstn3mLmBuvPrkvbVEMKn46g9tMbcs21RQfbvnES1FREp2CwRNwkvsy8nF72Sfnzj", expect: { success: true } },
    { name: "open_while_paused_refused", signature: "4BwJGmUxkLS3xaAqmyHMy879MoCAQAvJqK3awUgRzarfuibryVjd3rt9ShB358AWMFMwqSJwvFcZvudFv4sjUQZx", expect: { success: false, errorCode: 6005, errorName: "ProtocolHalted" } },
    { name: "set_pause_off", signature: "36fKUB79DcTLSEsWAqwiHqSvGJtfnG3oS4wX2P4onAim51XaP1MfNZ3iNk3S2RjzFebTtC5W5LYdjVq9TCzocd2D", expect: { success: true } },
    { name: "kill_switch_revoke", signature: "5g2K4mxexbsit5wCENc4BEj9qeFL3bymZLasjiyzrZFx9SpGkEgG9fL12Au9WvPnNYALz3ML8iGrZt4xHJ17ydxY", expect: { success: true } },
  ];
  let resumed = false;
  if (mandateInfo.value) {
    // The receipts FILE is authoritative once it exists (it carries every
    // proof including v1.0.1); the hardcoded table is the pre-file fallback.
    let entries: ResumeEntry[] = RESUME_PROOFS;
    if (existsSync(RECEIPTS_PATH)) {
      try {
        const fromFile = (
          JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as DevnetReceipts
        ).proofs;
        if (fromFile && fromFile.length > 0) {
          entries = fromFile.flatMap((pr) =>
            typeof pr.signature === "string"
              ? [{ name: pr.name, signature: pr.signature, expect: pr.expect }]
              : [],
          );
        }
      } catch {
        /* unreadable receipts → keep the hardcoded fallback */
      }
    }
    console.log(
      `mandate already initialized — re-reading ${entries.length} recorded proofs on-chain…`,
    );
    for (const r of entries) {
      const tx = await withRetry("getTransaction(resume)", () =>
        rpc
          .getTransaction(r.signature as Signature, {
            commitment: "confirmed",
            encoding: "json",
            maxSupportedTransactionVersion: 0,
          })
          .send(),
      );
      if (!tx) throw new Error(`resume proof ${r.name} not found on-chain (${r.signature})`);
      const err = tx.meta?.err;
      const logs = [...(tx.meta?.logMessages ?? [])];
      let observed: DevnetProof["observed"];
      let status: ProofStatus;
      if (err === null || err === undefined) {
        observed = { status: "success", logs };
        status = r.expect.success ? "confirmed" : "error";
      } else {
        const codeLog = logs.find((l: string) => l.includes("custom program error: 0x"));
        const codeHex = codeLog ? /0x([0-9a-fA-F]+)/.exec(codeLog)?.[1] : null;
        const code = codeHex ? Number.parseInt(codeHex, 16) : undefined;
        observed = {
          status: "error",
          errorCode: code,
          errorName: code !== undefined ? (ERROR_NAMES[code] ?? `Custom(${code})`) : undefined,
          logs,
        };
        status = !r.expect.success && code === r.expect.errorCode ? "confirmed" : "error";
      }
      proofs.push({
        name: r.name,
        signature: r.signature,
        slot: Number(tx.slot),
        blockTimeUtc: nowUtc(tx.blockTime),
        explorer: `https://solscan.io/tx/${r.signature}?cluster=devnet`,
        expect: r.expect,
        observed,
        status,
      });
      console.log(
        `  ↻ ${r.name} → ${status}${observed.errorCode !== undefined ? ` (${observed.errorCode})` : ""}  ${r.signature}`,
      );
      if (status !== "confirmed") {
        throw new Error(`resume proof ${r.name} mismatched on-chain (got ${JSON.stringify(observed)})`);
      }
    }
    resumed = true;
  }

  // ---- FRESH MODE ---------------------------------------------------------
  console.log("fresh mode: discovering REAL Pyth PriceUpdateV2 accounts on devnet…");

  const base58 = getBase58Decoder();

  /**
   * Discover receiver-owned Full-verification price accounts for a feed.
   * Slice layout (offset 40): ver(1) feed(32) price(8) conf(8) expo(4) publish(8).
   */
  async function discover(feedHex: string): Promise<OracleAccount[]> {
    const rows = await withRetry(`getProgramAccounts(${feedHex.slice(0, 8)})`, () =>
      rpc.getProgramAccounts(RECEIVER_ID, {
        encoding: "base64",
        filters: [
          { dataSize: 134n },
          {
            // 0x01 → base58 "2" = VerificationLevel::Full
            memcmp: { offset: 40n, bytes: "2" as never, encoding: "base58" },
          },
          {
            memcmp: {
              offset: 41n,
              bytes: base58.decode(hexToBytes(feedHex)) as never,
              encoding: "base58",
            },
          },
        ],
        dataSlice: { offset: 40, length: 61 },
        commitment: "confirmed",
      }).send(),
    );
    const now = BigInt(Math.floor(Date.now() / 1000));
    const out: OracleAccount[] = [];
    for (const row of rows) {
      const data = row.account.data;
      // Kit returns base64 account data as a [bytes, encoding] tuple.
      const b64 = typeof data === "string" ? data : Array.isArray(data) ? data[0] : null;
      if (typeof b64 !== "string") continue;
      const bytes = Uint8Array.from(Buffer.from(b64, "base64"));
      if (bytes.length < 61 || bytes[0] !== 1) continue;
      const feed = Buffer.from(bytes.subarray(1, 33)).toString("hex");
      if (feed !== feedHex) continue;
      const priceRaw = readLe(bytes, 33, 8, true);
      const confRaw = readLe(bytes, 41, 8, false);
      const exponent = Number(readLe(bytes, 49, 4, true));
      const publishTime = readLe(bytes, 53, 8, true);
      if (priceRaw <= 0n || exponent !== -8) continue;
      const ageSeconds = Number(now - publishTime);
      const confBps = Number((confRaw * 10_000n) / priceRaw);
      out.push({
        address: row.pubkey as Address,
        priceRaw,
        confRaw,
        exponent,
        publishTime,
        ageSeconds,
        confBps,
        priceScaled: priceRaw * 10n, // expo -8 → PRICE_SCALE 10^9
      });
    }
    out.sort((a, b) => Number(b.publishTime - a.publishTime));
    return out;
  }

  const maxAge = Number(AGE_BOUND);
  const solAccounts = await discover(FEED_ID_HEX);
  const freshSol = solAccounts.filter((a) => a.ageSeconds <= maxAge);
  if (freshSol.length === 0) {
    throw new Error(`no Full SOL/USD account younger than ${maxAge}s on devnet`);
  }
  const fresh = freshSol[0]!;
  const wide = freshSol.find((a) => a.confBps >= 2) ?? fresh;
  const stale = solAccounts.filter((a) => a.ageSeconds > maxAge).at(-1);
  if (!stale) throw new Error(`no SOL/USD account older than ${maxAge}s on devnet`);

  let mismatch: OracleAccount | null = null;
  for (const feed of OTHER_FEED_HEX) {
    const found = (await discover(feed)).find((a) => a.ageSeconds <= maxAge);
    if (found) {
      mismatch = found;
      break;
    }
  }
  if (!mismatch) throw new Error("no fresh non-SOL Full account found for mismatch proof");

  const p = fresh.priceScaled;
  const entry0 = (p * 9n) / 10n; // in profit at spot → adverse = 0 → observe
  const stop0 = (p * 4n) / 10n; // far below spot → never hit during observe
  const entry1 = (p * 3n) / 2n;
  const stop1 = (p * 13n) / 10n; // above spot → stop fires; loss = 1333 bps < 2000
  console.log(
    `spot scaled=${p} (≈${Number(p) / 1e9}) | pos0 entry=${entry0} stop=${stop0} | ` +
      `pos1 entry=${entry1} stop=${stop1} | wide conf=${wide.confBps}bps | ` +
      `stale age=${stale.ageSeconds}s | mismatch feed account age=${mismatch.ageSeconds}s`,
  );

  const buildInit = () =>
    getInitializeMandateInstructionAsync({
      authority: deployer,
      mandate: mandateAddress,
      maxDailyLossBps: 2_000,
      maxLeverage: 5,
      autoHedgeThresholdBps: 750,
    });

  const owner = deployer.address;
  const [position0] = await findPositionPda(owner, mandateAddress, 0n);
  const [position1] = await findPositionPda(owner, mandateAddress, 1n);

  if (!resumed) {
    // 1. initialize_mandate
    assertProof(await sendForReceipt("initialize_mandate", buildInit, { success: true }));

    // 2. widen freshness window (no proof depends on races)
    assertProof(
      await sendForReceipt(
        "update_oracle_bounds_wide_window",
        () =>
          getUpdateOracleBoundsInstructionAsync({
            authority: deployer,
            mandate: mandateAddress,
            maxPriceAgeSeconds: AGE_BOUND,
            maxConfidenceBps: 100,
          }),
        { success: true },
      ),
    );

    // 3. open position 0 (long, in-profit entry, deep stop)
    assertProof(
      await sendForReceipt(
        "open_guarded_position",
        () =>
          getOpenGuardedPositionInstructionAsync({
            owner: deployer,
            mandate: mandateAddress,
            position: position0,
            side: generated.Side.Long,
            size: 1_000_000n,
            entryPrice: entry0,
            stopLossPrice: stop0,
          }),
        { success: true },
      ),
    );
  }

  const triggerIx = (priceUpdate: Address, position: Address) => () =>
    getTriggerEmberGuardOrHedgeInstructionAsync({
      crank: deployer,
      mandate: mandateAddress,
      positionOwner: owner,
      position,
      priceUpdate,
    });

  if (!resumed) {
  // 4. trigger → observe (real fresh price, in profit)
  assertProof(
    await sendForReceipt("trigger_observe", triggerIx(fresh.address, position0), {
      success: true,
    }),
  );

  // 5. trigger → StaleOracleRefused (6001) with a real years-old account
  assertProof(
    await sendForReceipt("trigger_stale_refused", triggerIx(stale.address, position0), {
      success: false,
      errorCode: 6001,
      errorName: "StaleOracleRefused",
    }),
  );

  // 6. trigger → OracleFeedMismatch (6004) with a real other-feed account
  assertProof(
    await sendForReceipt(
      "trigger_feed_mismatch_refused",
      triggerIx(mismatch.address, position0),
      { success: false, errorCode: 6004, errorName: "OracleFeedMismatch" },
    ),
  );

  // 7. tighten confidence bound to 1 bps → real conf ≥ 2 bps becomes "wide"
  assertProof(
    await sendForReceipt(
      "update_oracle_bounds_tight_conf",
      () =>
        getUpdateOracleBoundsInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
          maxPriceAgeSeconds: AGE_BOUND,
          maxConfidenceBps: 1,
        }),
      { success: true },
    ),
  );

  // 8. trigger → WideConfidenceRefused (6002)
  assertProof(
    await sendForReceipt(
      "trigger_wide_confidence_refused",
      triggerIx(wide.address, position0),
      { success: false, errorCode: 6002, errorName: "WideConfidenceRefused" },
    ),
  );

  // 9. open position 1 (long with stop above spot → stop fires next trigger)
  assertProof(
    await sendForReceipt(
      "open_guarded_position_for_stop",
      () =>
        getOpenGuardedPositionInstructionAsync({
          owner: deployer,
          mandate: mandateAddress,
          position: position1,
          side: generated.Side.Long,
          size: 1_000_000n,
          entryPrice: entry1,
          stopLossPrice: stop1,
        }),
      { success: true },
    ),
  );

  // 10. restore conf bound, then trigger → protective stop (price ≤ stop)
  assertProof(
    await sendForReceipt(
      "update_oracle_bounds_restore",
      () =>
        getUpdateOracleBoundsInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
          maxPriceAgeSeconds: AGE_BOUND,
          maxConfidenceBps: 100,
        }),
      { success: true },
    ),
  );
  const stopOracle = freshSol.find((a) => a.confBps <= 100) ?? fresh;
  assertProof(
    await sendForReceipt(
      "trigger_protective_stop",
      triggerIx(stopOracle.address, position1),
      { success: true },
    ),
  );

  // 11. trigger on stopped position → PositionNotActive (6010)
  assertProof(
    await sendForReceipt(
      "trigger_position_not_active_refused",
      triggerIx(fresh.address, position1),
      { success: false, errorCode: 6010, errorName: "PositionNotActive" },
    ),
  );

  // 12. pause block: pause on → open refused (6005) → pause off
  assertProof(
    await sendForReceipt(
      "set_pause_on",
      () =>
        getSetPauseInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
          paused: true,
        }),
      { success: true },
    ),
  );
  const [position2] = await findPositionPda(owner, mandateAddress, 2n);
  assertProof(
    await sendForReceipt(
      "open_while_paused_refused",
      () =>
        getOpenGuardedPositionInstructionAsync({
          owner: deployer,
          mandate: mandateAddress,
          position: position2,
          side: generated.Side.Long,
          size: 1_000_000n,
          entryPrice: entry0,
          stopLossPrice: stop0,
        }),
      { success: false, errorCode: 6005, errorName: "ProtocolHalted" },
    ),
  );
  assertProof(
    await sendForReceipt(
      "set_pause_off",
      () =>
        getSetPauseInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
          paused: false,
        }),
      { success: true },
    ),
  );

  // 13. kill switch → terminal; open and admin refuse afterwards
  assertProof(
    await sendForReceipt(
      "kill_switch_revoke",
      () =>
        getKillSwitchRevokeInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
        }),
      { success: true },
    ),
  );
  }

  // positionCount is 2 (the paused-open was refused) → id 2, PDA never created.
  if (!proofs.some((p2) => p2.name === "open_after_revoke_refused")) {
  const [positionRetry] = await findPositionPda(owner, mandateAddress, 2n);
  assertProof(
    await sendForReceipt(
      "open_after_revoke_refused",
      () =>
        getOpenGuardedPositionInstructionAsync({
          owner: deployer,
          mandate: mandateAddress,
          position: positionRetry,
          side: generated.Side.Long,
          size: 1_000_000n,
          entryPrice: entry0,
          stopLossPrice: stop0,
        }),
      { success: false, errorCode: 6005, errorName: "ProtocolHalted" },
    ),
  );
  assertProof(
    await sendForReceipt(
      "set_pause_after_revoke_refused",
      () =>
        getSetPauseInstructionAsync({
          authority: deployer,
          mandate: mandateAddress,
          paused: false,
        }),
      { success: false, errorCode: 6012, errorName: "AlreadyRevoked" },
    ),
  );
  }

  // ---- v1.0.1 proofs: emergency close + binary Yes/No hedge ---------------
  const hasProof = (name: string) => proofs.some((p2) => p2.name === name);

  if (!hasProof("emergency_close_position")) {
    assertProof(
      await sendForReceipt(
        "emergency_close_position",
        () =>
          getEmergencyClosePositionInstructionAsync({
            owner: deployer,
            mandate: mandateAddress,
            position: position0,
            positionId: 0n,
          }),
        { success: true },
      ),
    );
  }

  const [binary0] = await findBinaryHedgePda(owner, 0n);
  const [binary1] = await findBinaryHedgePda(owner, 1n);
  const binaryExpiry = BigInt(Math.floor(Date.now() / 1000) + 45);
  const binaryStake = 10_000_000n; // 0.01 SOL
  // `Yes` on binary0 wins unless SOL halves inside 45 s (settle price >= target).
  const targetYes = p / 2n;

  if (!hasProof("open_binary_hedge")) {
    assertProof(
      await sendForReceipt(
        "open_binary_hedge",
        () =>
          getOpenBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary0,
            binaryId: 0n,
            side: generated.HedgeOutcome.Yes,
            targetPrice: targetYes,
            expiryTimestamp: binaryExpiry,
            collateralLamports: binaryStake,
          }),
        { success: true },
      ),
    );
  }
  if (!hasProof("open_binary_hedge_second")) {
    assertProof(
      await sendForReceipt(
        "open_binary_hedge_second",
        () =>
          getOpenBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary1,
            binaryId: 1n,
            side: generated.HedgeOutcome.Yes,
            targetPrice: p * 2n,
            expiryTimestamp: binaryExpiry,
            collateralLamports: binaryStake,
          }),
        { success: true },
      ),
    );
  }
  if (!hasProof("settle_before_expiry_refused")) {
    assertProof(
      await sendForReceipt(
        "settle_before_expiry_refused",
        () =>
          getSettleBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary1,
            mandate: mandateAddress,
            priceUpdate: fresh.address,
            binaryId: 1n,
          }),
        { success: false, errorCode: 6014, errorName: "BinaryNotExpired" },
      ),
    );
  }

  // Wait out the binary TTL (45 s) plus buffer before post-expiry proofs.
  const waitMs = Number(binaryExpiry) * 1000 + 3_000 - Date.now();
  if (waitMs > 0 && !hasProof("settle_after_expiry")) {
    console.log(`⏳ waiting ${Math.ceil(waitMs / 1000)}s for binary expiry…`);
    await new Promise((resolveSleep) => setTimeout(resolveSleep, waitMs));
  }

  // Fail-closed oracle refusals on binary1 (stays Open — stake locked).
  const wideBinary = solAccounts.find(
    (a) => a.ageSeconds <= maxAge && a.confBps > 100,
  );
  if (!hasProof("settle_wide_conf_refused") && wideBinary) {
    assertProof(
      await sendForReceipt(
        "settle_wide_conf_refused",
        () =>
          getSettleBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary1,
            mandate: mandateAddress,
            priceUpdate: wideBinary.address,
            binaryId: 1n,
          }),
        { success: false, errorCode: 6002, errorName: "WideConfidenceRefused" },
      ),
    );
  } else if (!hasProof("settle_wide_conf_refused")) {
    console.log("  ↷ no fresh >100 bps SOL/USD account on devnet — 6002 covered by cargo tests");
  }
  if (!hasProof("settle_feed_mismatch_refused")) {
    assertProof(
      await sendForReceipt(
        "settle_feed_mismatch_refused",
        () =>
          getSettleBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary1,
            mandate: mandateAddress,
            priceUpdate: mismatch!.address,
            binaryId: 1n,
          }),
        { success: false, errorCode: 6004, errorName: "OracleFeedMismatch" },
      ),
    );
  }
  if (!hasProof("settle_stale_refused")) {
    assertProof(
      await sendForReceipt(
        "settle_stale_refused",
        () =>
          getSettleBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary1,
            mandate: mandateAddress,
            priceUpdate: stale.address,
            binaryId: 1n,
          }),
        { success: false, errorCode: 6001, errorName: "StaleOracleRefused" },
      ),
    );
  }
  // Fresh settle of binary0 → deterministic refund (Yes wins at price >= spot/2).
  if (!hasProof("settle_after_expiry")) {
    assertProof(
      await sendForReceipt(
        "settle_after_expiry",
        () =>
          getSettleBinaryHedgeInstructionAsync({
            owner: deployer,
            binary: binary0,
            mandate: mandateAddress,
            priceUpdate: fresh.address,
            binaryId: 0n,
          }),
        { success: true },
      ),
    );
  }

  // Carry the deploy signature forward from a prior receipts file when the
  // env var is absent (integration runs re-write receipts in verify mode).
  let priorDeploySignature: string | null = null;
  if (existsSync(RECEIPTS_PATH)) {
    try {
      priorDeploySignature =
        (JSON.parse(readFileSync(RECEIPTS_PATH, "utf8")) as DevnetReceipts).deploySignature ?? null;
    } catch {
      /* ignore unreadable prior receipts */
    }
  }
  const failed = proofs.filter((p2) => p2.status !== "confirmed");
  const receipt: DevnetReceipts = {
    cluster: "devnet",
    programId: PROGRAM_ID,
    deploySignature: deploySignature ?? priorDeploySignature,
    idlSha256,
    anchorVersion: "1.2.1",
    protocolVersion: "1.0.1",
    gitCommit,
    generatedAtUtc: new Date().toISOString(),
    status:
      failed.length === 0
        ? "complete"
        : proofs.some((p2) => p2.status === "confirmed")
          ? "partial"
          : "pending",
    proofs,
  };
  mkdirSync(dirname(RECEIPTS_PATH), { recursive: true });
  writeFileSync(RECEIPTS_PATH, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`receipts → ${RECEIPTS_PATH} (${receipt.status}, ${proofs.length} proofs)`);
  if (failed.length > 0) {
    throw new Error(`${failed.length} proof(s) failed`);
  }

  const mandate = await client.fetchMandate();
  const position = await client.fetchPosition(position1);
  console.log(
    `final state: mandate revoked=${mandate.revoked} paused=${mandate.paused} ` +
      `| position1 status=${position.status} stoppedAt=${position.stoppedAtPrice ?? "—"}`,
  );
}

// Run only when executed directly (tsx scripts/prove-devnet.ts), not on import.
const invokedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
  runDevnetProofs().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}

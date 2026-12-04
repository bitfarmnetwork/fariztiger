/**
 * High-level AEGIS client — Kit-native.
 *
 * - Instruction building: Codama-generated `get*InstructionAsync` builders
 *   (never hand-encoded).
 * - Account decoding: Codama-generated `decode*` codecs.
 * - Sending: Kit blockhash message + `signTransactionMessageWithSigners` +
 *   `sendAndConfirmTransactionFactory`.
 * - Errors: thrown SolanaErrors carry `context.programError` (exact code and
 *   name) — match with `isAegisGuardError` from `./generated/errors/index.js`.
 */
import {
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  appendTransactionMessageInstructions,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type Rpc,
  type RpcSubscriptions,
  type TransactionSigner,
} from "@solana/kit";

import { DEVNET_RPC_URL, PYTH_SOL_USD_FEED_ID_HEX } from "./config/addresses.js";
import {
  getBinaryHedgeDecoder,
  getGuardMandateDecoder,
  getPositionHedgeDecoder,
} from "./generated/accounts/index.js";
import {
  getEmergencyClosePositionInstructionAsync,
  getInitializeMandateInstructionAsync,
  getKillSwitchRevokeInstructionAsync,
  getOpenBinaryHedgeInstructionAsync,
  getOpenGuardedPositionInstructionAsync,
  getSetPauseInstructionAsync,
  getSettleBinaryHedgeInstructionAsync,
  getTriggerEmberGuardOrHedgeInstructionAsync,
  getUpdateOracleBoundsInstructionAsync,
} from "./generated/instructions/index.js";
import { Side as SideEnum } from "./generated/types/side.js";
import { HedgeOutcome as HedgeOutcomeEnum } from "./generated/types/hedgeOutcome.js";
import { findBinaryHedgePda, findMandatePda, findPositionPda } from "./pdas.js";
import type { BinaryHedge, GuardMandate, HedgeOutcome, PositionHedge, Side } from "./types.js";

function toWsUrl(rpcUrl: string): string {
  return rpcUrl.replace(/^http/, "ws");
}

/** Unwrap Codama's `{ __option }` representation to `T | null`. */
function unwrapOption<T>(decoded: unknown): T | null {
  if (typeof decoded === "object" && decoded !== null && "__option" in decoded) {
    const option = decoded as { __option: string; value?: T };
    return option.__option === "Some" ? (option.value ?? null) : null;
  }
  return decoded as T | null;
}

export interface AegisClientConfig {
  /** Defaults to devnet. Any https URL is accepted. */
  rpcUrl?: string;
  /** Fee payer (and default authority) for sent transactions. */
  payer: TransactionSigner;
}

/** Result of a confirmed send. */
export interface SendReceipt {
  signature: string;
}

/**
 * Kit client for aegis-guard: decoded account reads, generated instruction
 * building, sign + confirm sends, and PDA derivation.
 */
export class AegisClient {
  readonly rpc: ReturnType<typeof createSolanaRpc>;
  readonly rpcSubscriptions: ReturnType<typeof createSolanaRpcSubscriptions>;
  readonly payer: TransactionSigner;
  private readonly sendAndConfirm: ReturnType<typeof sendAndConfirmTransactionFactory>;

  constructor(config: AegisClientConfig) {
    const rpcUrl = config.rpcUrl ?? DEVNET_RPC_URL;
    this.rpc = createSolanaRpc(rpcUrl);
    this.rpcSubscriptions = createSolanaRpcSubscriptions(toWsUrl(rpcUrl));
    this.payer = config.payer;
    // The cluster-brand overloads only match literal endpoints; any https URL
    // carries the same method surface, so the structural cast is safe here.
    this.sendAndConfirm = sendAndConfirmTransactionFactory({
      rpc: this.rpc as never,
      rpcSubscriptions: this.rpcSubscriptions as never,
    });
  }

  /** Global mandate PDA. */
  async mandateAddress(): Promise<Address> {
    return (await findMandatePda())[0];
  }

  /** Position PDA for `owner` + `positionId`. */
  async positionAddress(owner: Address, positionId: bigint): Promise<Address> {
    const mandate = await this.mandateAddress();
    return (await findPositionPda(owner, mandate, positionId))[0];
  }

  /** Fetch + decode the mandate account (Codama codec). */
  async fetchMandate(): Promise<GuardMandate> {
    const mandateAddress = await this.mandateAddress();
    const response = await this.rpc
      .getAccountInfo(mandateAddress, { encoding: "base64", commitment: "confirmed" })
      .send();
    const account = response.value;
    if (account === null) {
      throw new Error(`mandate account not found: ${mandateAddress}`);
    }
    const [base64Data] = account.data;
    const bytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    return getGuardMandateDecoder().decode(bytes) as unknown as GuardMandate;
  }

  /** Fetch + decode a position account (Codama codec). */
  async fetchPosition(positionAddress: Address): Promise<PositionHedge> {
    const response = await this.rpc
      .getAccountInfo(positionAddress, { encoding: "base64", commitment: "confirmed" })
      .send();
    const account = response.value;
    if (account === null) {
      throw new Error(`position account not found: ${positionAddress}`);
    }
    const [base64Data] = account.data;
    const bytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    const decoded = getPositionHedgeDecoder().decode(bytes) as unknown as {
      stoppedAtPrice: unknown;
      hedgeNotional: unknown;
      hedgeOutcome: unknown;
      side: number;
      status: number;
      [key: string]: unknown;
    };
    // Codama decodes Option<T> as { __option } and Rust enums as numbers —
    // normalise to the contract shapes: bigint | null, "yes" | "no" | null,
    // "long" | "short", "open" | "stopped" | "hedged".
    const side = decoded.side === 0 ? "long" : "short";
    const status =
      decoded.status === 0 ? "open" : decoded.status === 1 ? "stopped" : "hedged";
    const stoppedAtPrice = unwrapOption<bigint>(decoded.stoppedAtPrice);
    const hedgeNotional = unwrapOption<bigint>(decoded.hedgeNotional);
    const hedgeOutcomeRaw = unwrapOption<number>(decoded.hedgeOutcome);
    const hedgeOutcome =
      hedgeOutcomeRaw === null ? null : hedgeOutcomeRaw === 0 ? "yes" : "no";
    return {
      ...decoded,
      side,
      status,
      stoppedAtPrice,
      hedgeNotional,
      hedgeOutcome,
    } as unknown as PositionHedge;
  }

  /** `initialize_mandate(max_daily_loss_bps, max_leverage, auto_hedge_threshold_bps)`. */
  async initializeMandate(args: {
    maxDailyLossBps: number;
    maxLeverage: number;
    autoHedgeThresholdBps: number;
    authority?: TransactionSigner;
  }): Promise<SendReceipt> {
    const authority = args.authority ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const instruction = await getInitializeMandateInstructionAsync({
      authority,
      mandate: mandateAddress,
      maxDailyLossBps: args.maxDailyLossBps,
      maxLeverage: args.maxLeverage,
      autoHedgeThresholdBps: args.autoHedgeThresholdBps,
    });
    return this.send(instruction, [authority]);
  }

  /** `open_guarded_position(side, size, entry_price, stop_loss_price)`. */
  async openGuardedPosition(args: {
    side: Side;
    size: bigint;
    entryPrice: bigint;
    stopLossPrice: bigint;
    owner?: TransactionSigner;
    /** Defaults to the mandate's current `positionCount`. */
    positionId?: bigint;
  }): Promise<SendReceipt & { position: Address }> {
    const owner = args.owner ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const positionId =
      args.positionId ?? (await this.fetchMandate()).positionCount;
    const [positionAddress] = await findPositionPda(
      owner.address,
      mandateAddress,
      positionId,
    );
    const instruction = await getOpenGuardedPositionInstructionAsync({
      owner,
      mandate: mandateAddress,
      position: positionAddress,
      side: args.side === "long" ? SideEnum.Long : SideEnum.Short,
      size: args.size,
      entryPrice: args.entryPrice,
      stopLossPrice: args.stopLossPrice,
    });
    const receipt = await this.send(instruction, [owner]);
    return { ...receipt, position: positionAddress };
  }

  /**
   * `trigger_ember_guard_or_hedge(price_update)` — permissionless crank; the
   * caller only pays fees.
   */
  async triggerEmberGuardOrHedge(args: {
    positionOwner: Address;
    position: Address;
    priceUpdate: Address;
    crank?: TransactionSigner;
  }): Promise<SendReceipt> {
    const crank = args.crank ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const instruction = await getTriggerEmberGuardOrHedgeInstructionAsync({
      crank,
      mandate: mandateAddress,
      positionOwner: args.positionOwner,
      position: args.position,
      priceUpdate: args.priceUpdate,
    });
    return this.send(instruction, [crank]);
  }

  /** `kill_switch_revoke()` — single-tx halt + authority revocation. */
  async killSwitchRevoke(
    args: { authority?: TransactionSigner } = {},
  ): Promise<SendReceipt> {
    const authority = args.authority ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const instruction = await getKillSwitchRevokeInstructionAsync({
      authority,
      mandate: mandateAddress,
    });
    return this.send(instruction, [authority]);
  }

  /** `set_pause(paused)` — reversible; refused after revocation. */
  async setPause(args: {
    paused: boolean;
    authority?: TransactionSigner;
  }): Promise<SendReceipt> {
    const authority = args.authority ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const instruction = await getSetPauseInstructionAsync({
      authority,
      mandate: mandateAddress,
      paused: args.paused,
    });
    return this.send(instruction, [authority]);
  }

  /** `update_oracle_bounds(max_price_age_seconds, max_confidence_bps)`. */
  async updateOracleBounds(args: {
    maxPriceAgeSeconds: bigint;
    maxConfidenceBps: number;
    authority?: TransactionSigner;
  }): Promise<SendReceipt> {
    const authority = args.authority ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const instruction = await getUpdateOracleBoundsInstructionAsync({
      authority,
      mandate: mandateAddress,
      maxPriceAgeSeconds: args.maxPriceAgeSeconds,
      maxConfidenceBps: args.maxConfidenceBps,
    });
    return this.send(instruction, [authority]);
  }

  /** Binary event-hedge PDA for `owner` + `binaryId` (v1.0.1). */
  async binaryAddress(owner: Address, binaryId: bigint): Promise<Address> {
    return (await findBinaryHedgePda(owner, binaryId))[0];
  }

  /** Fetch + decode a binary event-hedge account (Codama codec). */
  async fetchBinary(binaryAddress: Address): Promise<BinaryHedge> {
    const response = await this.rpc
      .getAccountInfo(binaryAddress, { encoding: "base64", commitment: "confirmed" })
      .send();
    const account = response.value;
    if (account === null) {
      throw new Error(`binary hedge account not found: ${binaryAddress}`);
    }
    const [base64Data] = account.data;
    const bytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    const decoded = getBinaryHedgeDecoder().decode(bytes) as unknown as {
      side: number;
      status: number;
      settledPrice: unknown;
      settledAtTimestamp: unknown;
      pythFeedId: Uint8Array;
      [key: string]: unknown;
    };
    // Normalise numeric enums / Option / bytes to the contract shapes.
    const side: HedgeOutcome = decoded.side === 0 ? "yes" : "no";
    const status =
      decoded.status === 0 ? "open" : decoded.status === 1 ? "settled_won" : "settled_lost";
    const settledPrice = unwrapOption<bigint>(decoded.settledPrice);
    const settledAtTimestamp = unwrapOption<bigint>(decoded.settledAtTimestamp);
    const pythFeedIdHex = Array.from(decoded.pythFeedId, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    return {
      ...decoded,
      side,
      status,
      settledPrice,
      settledAtTimestamp,
      pythFeedIdHex,
    } as unknown as BinaryHedge;
  }

  /**
   * `emergency_close_position(position_id)` — owner exit with NO oracle
   * account in the instruction: never trapped by staleness, pause, or the
   * kill switch (v1.0.1 gap 1).
   */
  async emergencyClosePosition(args: {
    positionId: bigint;
    owner?: TransactionSigner;
  }): Promise<SendReceipt> {
    const owner = args.owner ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const [positionAddress] = await findPositionPda(
      owner.address,
      mandateAddress,
      args.positionId,
    );
    const instruction = await getEmergencyClosePositionInstructionAsync({
      owner,
      mandate: mandateAddress,
      position: positionAddress,
      positionId: args.positionId,
    });
    return this.send(instruction, [owner]);
  }

  /**
   * `open_binary_hedge(...)` — stake a binary `Yes`/`No` event hedge against
   * the pinned Pyth feed with a price target + expiry (v1.0.1 gap 2). The
   * account holds rent + stake; no mandate gate (user-scoped instrument).
   */
  async openBinaryHedge(args: {
    side: HedgeOutcome;
    targetPrice: bigint;
    /** Unix seconds; must be in (now + 30 s, now + 30 d]. */
    expiryTimestamp: bigint;
    collateralLamports: bigint;
    owner?: TransactionSigner;
    binaryId?: bigint;
  }): Promise<SendReceipt & { binary: Address }> {
    const owner = args.owner ?? this.payer;
    // Default id: highest existing id + 1 is caller-managed (no global
    // counter on-chain for the standalone instrument) — pass explicitly or
    // default to 0 for the first hedge.
    const binaryId = args.binaryId ?? 0n;
    const [binaryAddress] = await findBinaryHedgePda(owner.address, binaryId);
    const instruction = await getOpenBinaryHedgeInstructionAsync({
      owner,
      binary: binaryAddress,
      binaryId,
      side: args.side === "yes" ? HedgeOutcomeEnum.Yes : HedgeOutcomeEnum.No,
      targetPrice: args.targetPrice,
      expiryTimestamp: args.expiryTimestamp,
      collateralLamports: args.collateralLamports,
    });
    const receipt = await this.send(instruction, [owner]);
    return { ...receipt, binary: binaryAddress };
  }

  /** `settle_binary_hedge(binary_id)` — deterministic, fail-closed settlement. */
  async settleBinaryHedge(args: {
    binaryId: bigint;
    priceUpdate: Address;
    owner?: TransactionSigner;
  }): Promise<SendReceipt> {
    const owner = args.owner ?? this.payer;
    const mandateAddress = await this.mandateAddress();
    const [binaryAddress] = await findBinaryHedgePda(owner.address, args.binaryId);
    const instruction = await getSettleBinaryHedgeInstructionAsync({
      owner,
      binary: binaryAddress,
      mandate: mandateAddress,
      priceUpdate: args.priceUpdate,
      binaryId: args.binaryId,
    });
    return this.send(instruction, [owner]);
  }

  /** Pinned feed id this SDK targets (mirrors the program constant). */
  static get feedIdHex(): string {
    return PYTH_SOL_USD_FEED_ID_HEX;
  }

  /** Sign + send + confirm one generated instruction. */
  private async send(
    instruction: Instruction,
    signers: ReadonlyArray<TransactionSigner>,
  ): Promise<SendReceipt> {
    const feePayer = signers[0];
    if (feePayer === undefined) {
      throw new Error("at least one signer is required");
    }
    const latest = await this.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(feePayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latest.value, m),
      (m) => appendTransactionMessageInstructions([instruction], m),
    );
    const signed = await signTransactionMessageWithSigners(message);
    await this.sendAndConfirm(
      signed as Parameters<typeof this.sendAndConfirm>[0],
      { commitment: "confirmed" },
    );
    return { signature: getSignatureFromTransaction(signed) };
  }
}

/** Convenience factory. */
export function createAegisClient(config: AegisClientConfig): AegisClient {
  return new AegisClient(config);
}

export type { Rpc, RpcSubscriptions };

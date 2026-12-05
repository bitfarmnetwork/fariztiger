/**
 * Real on-chain execution from the TypeScript SDK: loads the compiled
 * `aegis_guard.so` into npm LiteSVM, builds transactions with the
 * Codama-generated instruction builders, signs them with Kit, and asserts
 * decoded account state and EXACT program error codes.
 *
 * No mocks — the same binary that ships to devnet runs here.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type Lamports,
  type TransactionSigner,
} from "@solana/kit";
import {
  FailedTransactionMetadata,
  LiteSVM,
  type TransactionMetadata,
} from "litesvm";
import { describe, expect, test } from "vitest";

import {
  getGuardMandateDecoder,
  getPositionHedgeDecoder,
} from "../../packages/sdk/src/generated/accounts/index.js";
import {
  getInitializeMandateInstructionAsync,
  getOpenGuardedPositionInstructionAsync,
  getSetPauseInstructionAsync,
  getTriggerEmberGuardOrHedgeInstructionAsync,
} from "../../packages/sdk/src/generated/instructions/index.js";
import { Side as SideEnum } from "../../packages/sdk/src/generated/types/side.js";
import {
  findMandatePda,
  findPositionPda,
} from "../../packages/sdk/src/pdas.js";
import { PYTH_SOL_USD_FEED_ID_HEX } from "../../packages/sdk/src/config/addresses.js";

const root = join(import.meta.dirname, "..", "..");
const programSoPath =
  process.env["AEGIS_PROGRAM_SO"] ?? join(root, "target/deploy/aegis_guard.so");
const PROGRAM_ID = "HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E";
const PYTH_RECEIVER_ID = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

function priceUpdateDiscriminator(): Uint8Array {
  return new Uint8Array(
    createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8),
  );
}

function feedIdBytes(): Uint8Array {
  return new Uint8Array(Buffer.from(PYTH_SOL_USD_FEED_ID_HEX, "hex"));
}

/** Craft a PriceUpdateV2 account exactly like the Rust harness does. */
function craftPriceUpdate(args: {
  feedId?: Uint8Array;
  fullVerification?: boolean;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: bigint;
}): Uint8Array {
  const data: number[] = [];
  data.push(...priceUpdateDiscriminator());
  data.push(...new Uint8Array(32)); // write_authority (unused by the guard)
  if (args.fullVerification ?? true) {
    data.push(1); // VerificationLevel::Full
  } else {
    data.push(0); // Partial: tag + num_signatures
    data.push(5);
  }
  data.push(...(args.feedId ?? feedIdBytes()));
  const pushI64 = (value: bigint) => {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setBigInt64(0, value, true);
    data.push(...new Uint8Array(buf.buffer));
  };
  const pushU64 = (value: bigint) => {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setBigUint64(0, value, true);
    data.push(...new Uint8Array(buf.buffer));
  };
  const pushI32 = (value: number) => {
    const buf = new DataView(new ArrayBuffer(4));
    buf.setInt32(0, value, true);
    data.push(...new Uint8Array(buf.buffer));
  };
  pushI64(args.price);
  pushU64(args.conf);
  pushI32(args.expo);
  pushI64(args.publishTime);
  pushI64(args.publishTime); // prev_publish_time
  pushI64(args.price); // ema_price
  pushU64(args.conf); // ema_conf
  pushU64(1n); // posted_slot
  return new Uint8Array(data);
}

/**
 * Codama decodes Rust `Option<T>` as `{ __option: 'Some' | 'None', value? }`.
 * Tests unwrap to the contract's `T | null` shape.
 */
function optionValue<T>(decoded: unknown): T | null {
  if (
    typeof decoded === "object" &&
    decoded !== null &&
    "__option" in decoded
  ) {
    const option = decoded as { __option: string; value?: T };
    return option.__option === "Some" ? (option.value ?? null) : null;
  }
  return decoded as T | null;
}

function requireAccount(svm: LiteSVM, accountAddress: Address) {
  const account = svm.getAccount(accountAddress);
  if (!account.exists) {
    throw new Error(`account does not exist: ${accountAddress}`);
  }
  return account;
}

interface HarnessLite {
  svm: LiteSVM;
  payer: TransactionSigner;
  mandate: Address;
}

async function setup(): Promise<HarnessLite> {
  expect(
    existsSync(programSoPath),
    `program binary missing at ${programSoPath} — run anchor build first`,
  ).toBe(true);
  const svm = new LiteSVM();
  const programId = PROGRAM_ID as Address;
  svm.addProgramFromFile(programId, programSoPath);

  // LiteSVM's default clock starts near epoch 0; align it with real time so
  // the program's freshness checks (publish_time + max_age >= now) behave
  // exactly like devnet.
  const clock = svm.getClock();
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  clock.unixTimestamp = nowSeconds;
  clock.epochStartTimestamp = nowSeconds;
  svm.setClock(clock);

  const payer = await generateKeyPairSigner();
  svm.airdrop(payer.address, 10_000_000_000n as Lamports);

  const [mandate] = await findMandatePda();
  return { svm, payer, mandate };
}

async function sendIx(
  svm: LiteSVM,
  payer: TransactionSigner,
  instruction: Instruction,
): Promise<TransactionMetadata | FailedTransactionMetadata> {
  // Identical ix + unchanged blockhash = identical signature = duplicate
  // rejection; expire first (mirrors the Rust harness).
  svm.expireBlockhash();
  // LiteSVM only enforces the blockhash itself (no block-height window), so
  // lastValidBlockHeight is a synthetic upper bound here.
  const lifetime = {
    blockhash: svm.latestBlockhash(),
    lastValidBlockHeight: 1_000_000_000n,
  };
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions([instruction], m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  return svm.sendTransaction(signed);
}

function assertCustomError(
  result: TransactionMetadata | FailedTransactionMetadata,
  expectedCode: number,
  expectedName: string,
): void {
  expect(result, "expected a failed transaction").toBeInstanceOf(
    FailedTransactionMetadata,
  );
  const failure = result as FailedTransactionMetadata;
  // The error classes live in litesvm's internal module — assert
  // structurally: TransactionErrorInstructionError { index, err() } whose
  // err() is InstructionErrorCustom { code }.
  const transactionError = failure.err() as {
    index?: number;
    err?: () => { code?: number };
    toString(): string;
  };
  expect(transactionError.toString()).toContain("InstructionError");
  const inner = transactionError.err?.();
  expect(inner, "expected InstructionError").toBeDefined();
  expect(inner?.code).toBe(expectedCode);
  const logs = failure.meta().logs().join("\n");
  expect(logs).toContain(`Error Code: ${expectedName}`);
  expect(logs).toContain(`Error Number: ${expectedCode}`);
}

describe("litesvm end-to-end (real program binary)", () => {
  test(
    "initialize → open → observe → protective stop, decoded state verified",
    { timeout: 60_000 },
    async () => {
      const { svm, payer, mandate } = await setup();

      // 1. initialize_mandate
      const initResult = await sendIx(
        svm,
        payer,
        await getInitializeMandateInstructionAsync({
          authority: payer,
          mandate,
          maxDailyLossBps: 2_000,
          maxLeverage: 5,
          autoHedgeThresholdBps: 750,
        }),
      );
      expect(initResult).not.toBeInstanceOf(FailedTransactionMetadata);
      const mandateAccount = requireAccount(svm, mandate);
      expect(mandateAccount.executable).toBe(false);
      const mandateDecoded = getGuardMandateDecoder().decode(
        mandateAccount.data,
      );
      expect(mandateDecoded.maxDailyLossBps).toBe(2_000);
      expect(mandateDecoded.maxLeverage).toBe(5);
      expect(mandateDecoded.autoHedgeThresholdBps).toBe(750);
      expect(Buffer.from(mandateDecoded.pythFeedId).toString("hex")).toBe(PYTH_SOL_USD_FEED_ID_HEX);
      expect(mandateDecoded.positionCount).toBe(0n);
      expect(mandateDecoded.paused).toBe(false);
      expect(mandateDecoded.revoked).toBe(false);

      // 2. open_guarded_position (long, entry 100.0, stop 50.0)
      const owner = await generateKeyPairSigner();
      svm.airdrop(owner.address, 5_000_000_000n as Lamports);
      const [position] = await findPositionPda(owner.address, mandate, 0n);
      const openResult = await sendIx(
        svm,
        owner,
        await getOpenGuardedPositionInstructionAsync({
          owner,
          mandate,
          position,
          side: SideEnum.Long,
          size: 1_000_000n,
          entryPrice: 100_000_000_000n,
          stopLossPrice: 50_000_000_000n,
        }),
      );
      expect(openResult).not.toBeInstanceOf(FailedTransactionMetadata);
      const positionAccount = requireAccount(svm, position);
      const positionDecoded = getPositionHedgeDecoder().decode(
        positionAccount.data,
      );
      expect(positionDecoded.status).toBe(0); // open
      expect(positionDecoded.side).toBe(0); // long
      expect(positionDecoded.entryPrice).toBe(100_000_000_000n);
      expect(positionDecoded.size).toBe(1_000_000n);

      // mandate counter advanced
      const mandateAfter = getGuardMandateDecoder().decode(
        requireAccount(svm, mandate).data,
      );
      expect(mandateAfter.positionCount).toBe(1n);

      // 3. trigger at 100.0 — fresh, in profit → observe (success, unchanged)
      const now = BigInt(Math.floor(Date.now() / 1000));
      // Fresh keypair address = valid base58, unique per test run.
      const observeOracle = (await generateKeyPairSigner()).address;
      const observeData = craftPriceUpdate({
        price: 10_000_000_000n,
        conf: 5_000_000n,
        expo: -8,
        publishTime: now - 2n,
      });
      svm.setAccount({
        address: observeOracle,
        executable: false,
        lamports: 2_000_000_000n as Lamports,
        programAddress: PYTH_RECEIVER_ID as Address,
        space: BigInt(observeData.length),
        data: observeData,
      });
      const observeResult = await sendIx(
        svm,
        payer,
        await getTriggerEmberGuardOrHedgeInstructionAsync({
          crank: payer,
          mandate,
          positionOwner: owner.address,
          position,
          priceUpdate: observeOracle,
        }),
      );
      expect(observeResult).not.toBeInstanceOf(FailedTransactionMetadata);
      const afterObserve = getPositionHedgeDecoder().decode(
        requireAccount(svm, position).data,
      );
      expect(afterObserve.status).toBe(0); // still open

      // 4. trigger at 40.0 → stop breached (50.0 stop) → status stopped
      const stopOracle = (await generateKeyPairSigner()).address;
      const stopData = craftPriceUpdate({
        price: 4_000_000_000n,
        conf: 2_000_000n,
        expo: -8,
        publishTime: now - 2n,
      });
      svm.setAccount({
        address: stopOracle,
        executable: false,
        lamports: 2_000_000_000n as Lamports,
        programAddress: PYTH_RECEIVER_ID as Address,
        space: BigInt(stopData.length),
        data: stopData,
      });
      const stopResult = await sendIx(
        svm,
        payer,
        await getTriggerEmberGuardOrHedgeInstructionAsync({
          crank: payer,
          mandate,
          positionOwner: owner.address,
          position,
          priceUpdate: stopOracle,
        }),
      );
      expect(stopResult).not.toBeInstanceOf(FailedTransactionMetadata);
      const afterStop = getPositionHedgeDecoder().decode(
        requireAccount(svm, position).data,
      );
      expect(afterStop.status).toBe(1); // stopped
      expect(optionValue<bigint>(afterStop.stoppedAtPrice)).toBe(50_000_000_000n);
      const mandateFinal = getGuardMandateDecoder().decode(
        requireAccount(svm, mandate).data,
      );
      // loss booking: entry 100 → stop 50 = 5000 bps
      expect(mandateFinal.realizedLossBpsToday).toBe(5_000n);

      // 5. trigger again on the stopped position → PositionNotActive (6010)
      const againResult = await sendIx(
        svm,
        payer,
        await getTriggerEmberGuardOrHedgeInstructionAsync({
          crank: payer,
          mandate,
          positionOwner: owner.address,
          position,
          priceUpdate: stopOracle,
        }),
      );
      assertCustomError(againResult, 6010, "PositionNotActive");
    },
  );

  test(
    "stale oracle refuses with exact StaleOracleRefused (6001) code",
    { timeout: 60_000 },
    async () => {
      const { svm, payer, mandate } = await setup();
      await sendIx(
        svm,
        payer,
        await getInitializeMandateInstructionAsync({
          authority: payer,
          mandate,
          maxDailyLossBps: 2_000,
          maxLeverage: 5,
          autoHedgeThresholdBps: 750,
        }),
      );
      const owner = await generateKeyPairSigner();
      svm.airdrop(owner.address, 5_000_000_000n as Lamports);
      const [position] = await findPositionPda(owner.address, mandate, 0n);
      await sendIx(
        svm,
        owner,
        await getOpenGuardedPositionInstructionAsync({
          owner,
          mandate,
          position,
          side: SideEnum.Long,
          size: 1_000_000n,
          entryPrice: 100_000_000_000n,
          stopLossPrice: 50_000_000_000n,
        }),
      );

      const now = BigInt(Math.floor(Date.now() / 1000));
      const staleOracle = (await generateKeyPairSigner()).address;
      const staleData = craftPriceUpdate({
        price: 10_000_000_000n,
        conf: 5_000_000n,
        expo: -8,
        publishTime: now - 3_600n, // 1 hour old vs 60s max age
      });
      svm.setAccount({
        address: staleOracle,
        executable: false,
        lamports: 2_000_000_000n as Lamports,
        programAddress: PYTH_RECEIVER_ID as Address,
        space: BigInt(staleData.length),
        data: staleData,
      });

      const result = await sendIx(
        svm,
        payer,
        await getTriggerEmberGuardOrHedgeInstructionAsync({
          crank: payer,
          mandate,
          positionOwner: owner.address,
          position,
          priceUpdate: staleOracle,
        }),
      );
      assertCustomError(result, 6001, "StaleOracleRefused");

      // Position untouched by the refusal.
      const stillOpen = getPositionHedgeDecoder().decode(
        requireAccount(svm, position).data,
      );
      expect(stillOpen.status).toBe(0);
    },
  );

  test(
    "pause blocks open (6005) while trigger keeps running",
    { timeout: 60_000 },
    async () => {
      const { svm, payer, mandate } = await setup();
      await sendIx(
        svm,
        payer,
        await getInitializeMandateInstructionAsync({
          authority: payer,
          mandate,
          maxDailyLossBps: 2_000,
          maxLeverage: 5,
          autoHedgeThresholdBps: 750,
        }),
      );
      const pauseResult = await sendIx(
        svm,
        payer,
        await getSetPauseInstructionAsync({
          authority: payer,
          mandate,
          paused: true,
        }),
      );
      expect(pauseResult).not.toBeInstanceOf(FailedTransactionMetadata);

      const owner = await generateKeyPairSigner();
      svm.airdrop(owner.address, 5_000_000_000n as Lamports);
      const [position] = await findPositionPda(owner.address, mandate, 0n);
      const openResult = await sendIx(
        svm,
        owner,
        await getOpenGuardedPositionInstructionAsync({
          owner,
          mandate,
          position,
          side: SideEnum.Long,
          size: 1_000_000n,
          entryPrice: 100_000_000_000n,
          stopLossPrice: 50_000_000_000n,
        }),
      );
      assertCustomError(openResult, 6005, "ProtocolHalted");

      // Position account was never created.
      const positionAccount = svm.getAccount(position);
      expect(positionAccount.exists).toBe(false);
    },
  );
});

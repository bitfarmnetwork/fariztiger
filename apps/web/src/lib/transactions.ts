import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getBase64Decoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type TransactionSigner,
  type TransactionMessageBytesBase64,
} from "@solana/kit";
import {
  getEmergencyClosePositionInstructionAsync,
  getOpenBinaryHedgeInstructionAsync,
  getSettleBinaryHedgeInstructionAsync,
  getKillSwitchRevokeInstructionAsync,
  getOpenGuardedPositionInstructionAsync,
} from "../../../../packages/sdk/lib/generated/instructions";
import { Side as InstructionSide } from "../../../../packages/sdk/lib/generated/types/side";
import {
  findBinaryHedgePda,
  findMandatePda,
  findPositionPda,
} from "../../../../packages/sdk/lib/pdas";
import type { Side } from "../../../../packages/sdk/lib/types";
import type { AppClient } from "../../app/providers";
export async function buildGlobalHalt(
  authority: TransactionSigner,
): Promise<Instruction> {
  const [mandate] = await findMandatePda();
  return getKillSwitchRevokeInstructionAsync({ authority, mandate });
}
export async function buildOpen(
  owner: TransactionSigner,
  args: {
    side: Side;
    positionId: bigint;
    size: bigint;
    entryPrice: bigint;
    stopLossPrice: bigint;
  },
): Promise<Instruction> {
  const [mandate] = await findMandatePda();
  const [position] = await findPositionPda(
    owner.address,
    mandate,
    args.positionId,
  );
  return getOpenGuardedPositionInstructionAsync({
    owner,
    mandate,
    position,
    side: args.side === "long" ? InstructionSide.Long : InstructionSide.Short,
    size: args.size,
    entryPrice: args.entryPrice,
    stopLossPrice: args.stopLossPrice,
  });
}
export async function buildEmergencyClose(owner:TransactionSigner,positionId:bigint):Promise<Instruction>{
 const [mandate]=await findMandatePda();
 const [position]=await findPositionPda(owner.address,mandate,positionId);
 return getEmergencyClosePositionInstructionAsync({owner,mandate,position,positionId});
}
export async function buildBinaryOpen(owner:TransactionSigner,args:{binaryId:bigint;side:"yes"|"no";targetPrice:bigint;expiryTimestamp:bigint;collateralLamports:bigint}):Promise<Instruction>{
 const [binary]=await findBinaryHedgePda(owner.address,args.binaryId);
 return getOpenBinaryHedgeInstructionAsync({...args,owner,binary,side:args.side==="yes"?0:1});
}
export async function buildBinarySettle(owner:TransactionSigner,binaryId:bigint,priceUpdate:import("@solana/kit").Address):Promise<Instruction>{
 const [binary]=await findBinaryHedgePda(owner.address,binaryId);
 const [mandate]=await findMandatePda();
 return getSettleBinaryHedgeInstructionAsync({owner,binary,mandate,priceUpdate,binaryId});
}
export async function sendVerified(
  client: AppClient,
  instruction: Instruction,
  signer: TransactionSigner,
  onProgress: (stage: string, signature?: string) => void,
): Promise<void> {
  const { value: lifetime } = await client.rpc
    .getLatestBlockhash({ commitment: "confirmed" })
    .send();
  const message = pipe(
    createTransactionMessage({ version: 1 }),
    (value) => setTransactionMessageFeePayerSigner(signer, value),
    (value) => setTransactionMessageLifetimeUsingBlockhash(lifetime, value),
    (value) => appendTransactionMessageInstructions([instruction], value),
  );
  onProgress("Simulating before wallet prompt");
  const unsigned = compileTransaction(message);
  const simulation = await client.rpc
    .simulateTransaction(getBase64EncodedWireTransaction(unsigned), {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
    })
    .send();
  if (simulation.value.err)
    throw new Error(
      `${JSON.stringify(simulation.value.err)} ${(simulation.value.logs ?? []).join("\n")}`,
    );
  const fee = await client.rpc
    .getFeeForMessage(
      getBase64Decoder().decode(
        unsigned.messageBytes,
      ) as TransactionMessageBytesBase64,
      { commitment: "confirmed" },
    )
    .send();
  if (fee.value === null)
    throw new Error("RPC fee estimate unavailable; refusing wallet prompt");
  onProgress(
    `Awaiting wallet signature · network fee ${fee.value.toString()} lamports`,
  );
  const transaction = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(transaction);
  onProgress("Signed · submitting", signature);
  await client.rpc
    .sendTransaction(getBase64EncodedWireTransaction(transaction), {
      encoding: "base64",
      skipPreflight: false,
    })
    .send();
  onProgress("Submitted", signature);
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const response = await client.rpc
      .getSignatureStatuses([signature], { searchTransactionHistory: true })
      .send();
    const status = response.value[0];
    if (status?.err) throw new Error(JSON.stringify(status.err));
    if (status?.confirmationStatus) {
      onProgress(status.confirmationStatus, signature);
      if (status.confirmationStatus === "finalized") return;
    }
    const height = await client.rpc
      .getBlockHeight({ commitment: "confirmed" })
      .send();
    if (height > lifetime.lastValidBlockHeight && !status)
      throw new Error("Blockhash expired or transaction dropped");
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(
    "Confirmation timed out. Check the signature in Solscan before retrying.",
  );
}

/** Anchor discriminator + PositionHedge::INIT_SPACE, derived from the supplied Rust fields. */
export const POSITION_ACCOUNT_SPACE =
  8 + 32 * 2 + 8 + 1 * 2 + 8 * 4 + (1 + 8) * 2 + (1 + 1) + 1;
export async function estimateNativeCosts(
  client: AppClient,
  instruction: Instruction,
  signer: TransactionSigner,
  createsPosition: boolean | bigint,
) {
  const { value: lifetime } = await client.rpc
    .getLatestBlockhash({ commitment: "confirmed" })
    .send();
  const message = pipe(
    createTransactionMessage({ version: 1 }),
    (value) => setTransactionMessageFeePayerSigner(signer, value),
    (value) => setTransactionMessageLifetimeUsingBlockhash(lifetime, value),
    (value) => appendTransactionMessageInstructions([instruction], value),
  );
  const transaction = compileTransaction(message);
  const encoded = getBase64Decoder().decode(
    transaction.messageBytes,
  ) as TransactionMessageBytesBase64;
  const fee = await client.rpc
    .getFeeForMessage(encoded, { commitment: "confirmed" })
    .send();
  if (fee.value === null)
    throw new Error("RPC cannot estimate this v1 message fee");
  const rent = createsPosition
    ? await client.rpc
        .getMinimumBalanceForRentExemption(typeof createsPosition === "bigint" ? createsPosition : BigInt(POSITION_ACCOUNT_SPACE))
        .send()
    : 0n;
  return { fee: fee.value, rent, estimatedAt: Date.now() };
}

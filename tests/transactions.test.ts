import { describe, expect, test } from "vitest";
import { createNoopSigner, address } from "@solana/kit";
import {
  buildEmergencyClose,
  buildBinaryOpen,
  buildBinarySettle,
  buildGlobalHalt,
  buildOpen,
  POSITION_ACCOUNT_SPACE,
} from "../apps/web/src/lib/transactions";
import {
  getEmergencyClosePositionInstructionDataDecoder,
  getOpenBinaryHedgeInstructionDataDecoder,
  getSettleBinaryHedgeInstructionDataDecoder,
  getKillSwitchRevokeInstructionDataDecoder,
  getOpenGuardedPositionInstructionDataDecoder,
} from "../packages/sdk/src/generated/instructions";
import { findBinaryHedgePda, findMandatePda, findPositionPda } from "../packages/sdk/src/pdas";
import { receiptCandidates } from "../apps/web/src/lib/receipts";
import contract from "../00_GOVERNANCE/api-contract.json";
const signer = createNoopSigner(address(contract.program.programId));
describe("SDK-backed emergency and open builders", () => {
  test("Global Halt builds exactly the generated kill instruction, not a close or open", async () => {
    const instruction = await buildGlobalHalt(signer);
    expect(instruction.programAddress).toBe(contract.program.programId);
    expect(
      getKillSwitchRevokeInstructionDataDecoder().decode(instruction.data!)
        .discriminator,
    ).toEqual(
      new Uint8Array(
        Buffer.from(
          contract.instructions.find(
            (item) => item.name === "kill_switch_revoke",
          )!.discriminatorHex,
          "hex",
        ),
      ),
    );
    expect(instruction.accounts).toHaveLength(2);
    expect(instruction.accounts![0].address).toBe(signer.address);
    expect(instruction.accounts![1].address).toBe((await findMandatePda())[0]);
  });
  test("owner emergency close has exactly three accounts and no oracle",async()=>{
    const ix=await buildEmergencyClose(signer,7n);
    expect(ix.accounts).toHaveLength(3);
    expect(ix.accounts![0].address).toBe(signer.address);
    expect(ix.accounts![2].address).toBe((await findPositionPda(signer.address,(await findMandatePda())[0],7n))[0]);
    expect(getEmergencyClosePositionInstructionDataDecoder().decode(ix.data!).positionId).toBe(7n);
  });
  test("binary open uses user scoped PDA and exact raw stake, target, expiry",async()=>{
   const args={binaryId:11n,side:'no' as const,targetPrice:125000000001n,expiryTimestamp:1800000000n,collateralLamports:1000001n};
   const ix=await buildBinaryOpen(signer,args),data=getOpenBinaryHedgeInstructionDataDecoder().decode(ix.data!);
   expect(data).toMatchObject({...args,side:1});expect(ix.accounts).toHaveLength(3);expect(ix.accounts![1].address).toBe((await findBinaryHedgePda(signer.address,11n))[0]);
  });
  test("binary settle pins binary, mandate and selected Devnet oracle",async()=>{
   const ix=await buildBinarySettle(signer,11n,signer.address);expect(ix.accounts).toHaveLength(4);expect(ix.accounts![3].address).toBe(signer.address);expect(getSettleBinaryHedgeInstructionDataDecoder().decode(ix.data!).binaryId).toBe(11n);
  });
  test("open builder preserves exact side, raw quote size, scaled entry and stop; derives next PDA", async () => {
    const instruction = await buildOpen(signer, {
      side: "short",
      positionId: 4n,
      size: 100000001n,
      entryPrice: 100000000000n,
      stopLossPrice: 103500000000n,
    });
    const decoded = getOpenGuardedPositionInstructionDataDecoder().decode(
      instruction.data!,
    );
    expect(decoded.side).toBe(1);
    expect(decoded.size).toBe(100000001n);
    expect(decoded.stopLossPrice).toBe(103500000000n);
    const [mandate] = await findMandatePda();
    expect(instruction.accounts![2].address).toBe(
      (await findPositionPda(signer.address, mandate, 4n))[0],
    );
  });
  test("account-space expression matches every Rust PositionHedge field, including max Option payloads", () => {
    expect(POSITION_ACCOUNT_SPACE).toBe(135);
  });
});
describe("receipt trust boundary", () => {
  test("pending with no signatures is valid but not invented proof", () => {
    const input = {
      cluster: "devnet",
      programId: contract.program.programId,
      proofs: [],
    };
    expect(
      receiptCandidates(input, contract.program.programId).proofs,
    ).toHaveLength(0);
  });
  test("wrong cluster, wrong program and malformed signatures are rejected", () => {
    expect(() =>
      receiptCandidates(
        {
          cluster: "mainnet-beta",
          programId: contract.program.programId,
          proofs: [],
        },
        contract.program.programId,
      ),
    ).toThrow();
    expect(() =>
      receiptCandidates(
        { cluster: "devnet", programId: "wrong", proofs: [] },
        contract.program.programId,
      ),
    ).toThrow();
    expect(() =>
      receiptCandidates(
        {
          cluster: "devnet",
          programId: contract.program.programId,
          proofs: [
            {
              name: "invalid_input",
              expect: "success",
              signature: "not a signature",
            },
          ],
        },
        contract.program.programId,
      ),
    ).toThrow();
  });
});

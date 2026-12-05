import { createSolanaRpc } from "@solana/kit";
import { resolveRpc } from "./rpc-endpoints";
import { findMandatePda } from "../../../../packages/sdk/lib/pdas";
import {
  getGuardMandateDecoder,
  GUARD_MANDATE_DISCRIMINATOR,
} from "../../../../packages/sdk/lib/generated/accounts/guardMandate";
import { AEGIS_GUARD_PROGRAM_ADDRESS } from "../../../../packages/sdk/lib/config/addresses";
import type { GuardMandate } from "../../../../packages/sdk/lib/types";
export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
function assertDevnetSetup(): void {
  if (!process.env.NEXT_PUBLIC_SOLANA_RPC_URL)
    throw new Error("Setup required: NEXT_PUBLIC_SOLANA_RPC_URL");
  if (process.env.NEXT_PUBLIC_CLUSTER !== "devnet")
    throw new Error("Setup required: NEXT_PUBLIC_CLUSTER=devnet");
  if (process.env.NEXT_PUBLIC_PROGRAM_ID !== AEGIS_GUARD_PROGRAM_ADDRESS)
    throw new Error(
      "Setup required: NEXT_PUBLIC_PROGRAM_ID must match authoritative SDK",
    );
}
/** Devnet RPC for server routes: a genesis-verified private endpoint, else the public one. */
export async function rpcUrl(): Promise<string> {
  assertDevnetSetup();
  return (await resolveRpc("devnet")).url;
}
export async function readMandate(): Promise<GuardMandate> {
  const rpc = createSolanaRpc(await rpcUrl());
  const [mandateAddress] = await findMandatePda();
  const response = await rpc
    .getAccountInfo(mandateAddress, {
      encoding: "base64",
      commitment: "confirmed",
    })
    .send({ abortSignal: AbortSignal.timeout(8000) });
  if (!response.value)
    throw new Error("Setup required: mandate PDA not initialized on Devnet");
  if (response.value.owner !== AEGIS_GUARD_PROGRAM_ADDRESS)
    throw new Error("Mandate account owner mismatch");
  const bytes = new Uint8Array(Buffer.from(response.value.data[0], "base64"));
  if (
    !GUARD_MANDATE_DISCRIMINATOR.every((value, index) => bytes[index] === value)
  )
    throw new Error("Invalid mandate discriminator");
  const decoded = getGuardMandateDecoder().decode(bytes);
  return {
    ...decoded,
    pythFeedIdHex: Buffer.from(decoded.pythFeedId).toString("hex"),
  };
}
export function wire(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_, entry: unknown) =>
      typeof entry === "bigint" ? entry.toString() : entry,
    ),
  );
}

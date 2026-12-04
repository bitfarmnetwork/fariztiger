/**
 * PDA derivation — thin wrappers over Kit's `getProgramDerivedAddress`.
 * Seeds come from `config/addresses.ts` (mirroring the program), never from
 * ad-hoc byte literals.
 */
import {
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
} from "@solana/kit";

import {
  AEGIS_GUARD_PROGRAM_ADDRESS,
  BINARY_SEED,
  MANDATE_SEED,
  POSITION_SEED,
} from "./config/addresses.js";

/** Global mandate singleton PDA: seeds = ["mandate"]. */
export async function findMandatePda(): Promise<readonly [Address, number]> {
  const [mandateAddress, bump] = await getProgramDerivedAddress({
    programAddress: AEGIS_GUARD_PROGRAM_ADDRESS,
    seeds: [MANDATE_SEED],
  });
  return [mandateAddress, bump] as const;
}

/**
 * Position PDA: seeds = ["position", owner, mandate, positionId u64 LE].
 * `positionId` is the mandate's counter at open time.
 */
export async function findPositionPda(
  ownerAddress: Address,
  mandateAddress: Address,
  positionId: bigint,
): Promise<readonly [Address, number]> {
  if (positionId < 0n || positionId > (1n << 64n) - 1n) {
    throw new RangeError("positionId must fit in u64");
  }
  const addressEncoder = getAddressEncoder();
  const idBytes = new Uint8Array(8);
  let remaining = positionId;
  for (let index = 0; index < 8; index += 1) {
    idBytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  const [positionAddress, bump] = await getProgramDerivedAddress({
    programAddress: AEGIS_GUARD_PROGRAM_ADDRESS,
    seeds: [
      POSITION_SEED,
      addressEncoder.encode(ownerAddress),
      addressEncoder.encode(mandateAddress),
      idBytes,
    ],
  });
  return [positionAddress, bump] as const;
}

/**
 * Binary event-hedge PDA: seeds = ["binary", owner, binaryId u64 LE] (v1.0.1).
 * User-scoped — no mandate in the derivation, so it works while halted.
 */
export async function findBinaryHedgePda(
  ownerAddress: Address,
  binaryId: bigint,
): Promise<readonly [Address, number]> {
  if (binaryId < 0n || binaryId > (1n << 64n) - 1n) {
    throw new RangeError("binaryId must fit in u64");
  }
  const addressEncoder = getAddressEncoder();
  const idBytes = new Uint8Array(8);
  let remaining = binaryId;
  for (let index = 0; index < 8; index += 1) {
    idBytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  const [binaryAddress, bump] = await getProgramDerivedAddress({
    programAddress: AEGIS_GUARD_PROGRAM_ADDRESS,
    seeds: [BINARY_SEED, addressEncoder.encode(ownerAddress), idBytes],
  });
  return [binaryAddress, bump] as const;
}

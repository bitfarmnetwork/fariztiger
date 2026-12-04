/**
 * PDA derivation + address hygiene: determinism, seed sensitivity, and the
 * base58 case-sensitivity rules (skill §3.1).
 */
import {
  address,
  getAddressEncoder,
  isAddress,
  type Address,
} from "@solana/kit";
import { describe, expect, test } from "vitest";

import {
  AEGIS_GUARD_PROGRAM_ADDRESS,
  MANDATE_SEED,
  POSITION_SEED,
  PYTH_SOL_USD_FEED_ID_HEX,
  PYTH_RECEIVER_ADDRESS,
} from "../../packages/sdk/src/config/addresses.js";
import {
  findBinaryHedgePda,
  findMandatePda,
  findPositionPda,
} from "../../packages/sdk/src/pdas.js";

const encoder = getAddressEncoder();

describe("findMandatePda", () => {
  test("derives the published contract address deterministically", async () => {
    const [mandate, bump] = await findMandatePda();
    // Must match 00_GOVERNANCE/api-contract.json pdaSeeds.guardMandate.
    expect(mandate).toBe("E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX");
    expect(bump).toBe(254);
    const [again] = await findMandatePda();
    expect(again).toBe(mandate);
  });
});

describe("findPositionPda", () => {
  test("derives the published example address for owner+id0", async () => {
    const mandate = (await findMandatePda())[0];
    const owner: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    const [position, bump] = await findPositionPda(owner, mandate, 0n);
    expect(position).toBe("i2fREumXwoN7MdvY7LWgd4kPs1eJVcWH1gp3ASu8oZA");
    expect(bump).toBe(255);
  });

  test("different owners never collide", async () => {
    const mandate = (await findMandatePda())[0];
    const ownerA: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    const ownerB: Address = address("8QKvF2j9pZkQnR3r2mWQv1cH6tYbPdLxAaUuVvSsNnM");
    const [positionA] = await findPositionPda(ownerA, mandate, 0n);
    const [positionB] = await findPositionPda(ownerB, mandate, 0n);
    expect(positionA).not.toBe(positionB);
  });

  test("position ids are strictly distinct per owner", async () => {
    const mandate = (await findMandatePda())[0];
    const owner: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    const seen = new Set<string>();
    for (let id = 0n; id < 64n; id += 1n) {
      const [position] = await findPositionPda(owner, mandate, id);
      expect(seen.has(position)).toBe(false);
      seen.add(position);
    }
    expect(seen.size).toBe(64);
  });

  test("rejects ids outside u64", async () => {
    const mandate = (await findMandatePda())[0];
    const owner: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    await expect(
      findPositionPda(owner, mandate, -1n),
    ).rejects.toThrow(RangeError);
    await expect(
      findPositionPda(owner, mandate, 1n << 64n),
    ).rejects.toThrow(RangeError);
  });
});

describe("address hygiene (base58 is case sensitive)", () => {
  test("published addresses validate through isAddress", () => {
    expect(isAddress(AEGIS_GUARD_PROGRAM_ADDRESS)).toBe(true);
    expect(isAddress(PYTH_RECEIVER_ADDRESS)).toBe(true);
    expect(isAddress("E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX")).toBe(true);
  });

  test("case-mangled variants are rejected or differ — never normalise base58", () => {
    const mandatePda = "E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX";
    // Lowercasing leaves the base58 alphabet but decodes to a different
    // (wrong-length) value → rejected outright.
    expect(isAddress(mandatePda.toLowerCase())).toBe(false);
    // Uppercasing stays32 bytes but is a DIFFERENT address — comparing
    // case-normalised strings would alias two distinct pubkeys.
    expect(isAddress(mandatePda.toUpperCase())).toBe(true);
    expect(mandatePda.toUpperCase()).not.toBe(mandatePda);
  });

  test("seed bytes match the program byte-for-byte", () => {
    expect(Buffer.from(MANDATE_SEED).toString("utf8")).toBe("mandate");
    expect(Buffer.from(POSITION_SEED).toString("utf8")).toBe("position");
    expect(Buffer.from(MANDATE_SEED).toString("hex")).toBe("6d616e64617465");
    expect(Buffer.from(POSITION_SEED).toString("hex")).toBe("706f736974696f6e");
  });

  test("feed id is 32-byte hex (not base58)", () => {
    expect(PYTH_SOL_USD_FEED_ID_HEX).toMatch(/^[0-9a-f]{64}$/);
    expect(Buffer.from(PYTH_SOL_USD_FEED_ID_HEX, "hex")).toHaveLength(32);
  });

  test("address encoder round-trips a pubkey to 32 bytes", () => {
    const bytes = encoder.encode(AEGIS_GUARD_PROGRAM_ADDRESS);
    expect(bytes).toHaveLength(32);
  });
});

describe("findBinaryHedgePda", () => {
  test("derives deterministically and is seed-sensitive (v1.0.1)", async () => {
    const owner: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    const [binary, bump] = await findBinaryHedgePda(owner, 0n);
    expect(isAddress(binary)).toBe(true);
    expect(bump).toBeGreaterThanOrEqual(0);
    expect(bump).toBeLessThanOrEqual(255);
    const [again] = await findBinaryHedgePda(owner, 0n);
    expect(again).toBe(binary);

    // Different id → different address; different owner → different address.
    const [otherId] = await findBinaryHedgePda(owner, 1n);
    expect(otherId).not.toBe(binary);
    const otherOwner: Address = address("8QKvF2j9pZkQnR3r2mWQv1cH6tYbPdLxAaUuVvSsNnM");
    const [otherOwnerBinary] = await findBinaryHedgePda(otherOwner, 0n);
    expect(otherOwnerBinary).not.toBe(binary);

    // Never collides with the position PDA for the same owner/id.
    const mandate = (await findMandatePda())[0];
    const [position] = await findPositionPda(owner, mandate, 0n);
    expect(binary).not.toBe(position);
  });

  test("rejects ids outside u64", async () => {
    const owner: Address = address("Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL");
    await expect(findBinaryHedgePda(owner, -1n)).rejects.toThrow(RangeError);
    await expect(findBinaryHedgePda(owner, 1n << 64n)).rejects.toThrow(RangeError);
  });
});

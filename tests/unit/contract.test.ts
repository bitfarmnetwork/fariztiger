/**
 * Contract integrity gate (feeds Tray 3's Gate 0): the published
 * `00_GOVERNANCE/api-contract.json` must stay byte-consistent with the SDK
 * sources — types.ts hash, error tables, PDA constants and discriminators.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  AEGIS_ERROR_CODES,
  ANCHOR_CONSTRAINT_CODES,
  aegisErrorNameFromCode,
} from "../../packages/sdk/src/errors.js";
import {
  AEGIS_GUARD_PROGRAM_ADDRESS,
  MANDATE_SEED,
  POSITION_SEED,
  PYTH_SOL_USD_FEED_ID_HEX,
  PYTH_RECEIVER_ADDRESS,
} from "../../packages/sdk/src/config/addresses.js";

const root = join(import.meta.dirname, "..", "..");
const contract = JSON.parse(
  readFileSync(join(root, "00_GOVERNANCE/api-contract.json"), "utf8"),
) as {
  contractVersion: string;
  program: { programId: string; anchorVersion: string };
  typeScript: { sourceFile: string; sha256: string; interfaces: string };
  payloadSchemas: Record<string, unknown>;
  errorCodes: {
    program: Array<{ number: number; name: string; message: string }>;
    anchorConstraint: Array<{ number: number; name: string }>;
  };
  constants: Record<string, unknown>;
  pdaSeeds: {
    guardMandate: { address: string; canonicalBump: number; seeds: Array<string> };
    positionHedge: { seeds: Array<string>; example: { address: string } };
    binaryHedge: { seeds: string[]; example: { address: string } };
  };
  instructions: Array<{ name: string; discriminatorHex: string }>;
};

describe("api-contract.json integrity", () => {
  test("published contract is version 1.0.1 for tray 1 (binary gaps patch)", () => {
    expect(contract.contractVersion).toBe("1.0.1");
    expect(contract.program.programId).toBe(AEGIS_GUARD_PROGRAM_ADDRESS);
    expect(contract.program.anchorVersion).toBe("1.2.1");
  });

  test("embedded TypeScript matches packages/sdk/src/types.ts byte-for-byte", () => {
    const typesSource = readFileSync(
      join(root, contract.typeScript.sourceFile),
      "utf8",
    );
    expect(contract.typeScript.interfaces).toBe(typesSource);
    const digest = createHash("sha256").update(typesSource).digest("hex");
    expect(contract.typeScript.sha256).toBe(digest);
  });

  test("all payload schemas are published (incl. BinaryHedge)", () => {
    for (const name of [
      "GuardMandate",
      "PositionHedge",
      "BinaryHedge",
      "PythPriceSnapshot",
      "ShockSimulationResult",
      "DevnetReceipt",
    ]) {
      expect(contract.payloadSchemas[name]).toBeDefined();
    }
  });

  test("error codes match the SDK table exactly (name and number)", () => {
    expect(contract.errorCodes.program).toHaveLength(
      Object.keys(AEGIS_ERROR_CODES).length,
    );
    for (const entry of contract.errorCodes.program) {
      expect(AEGIS_ERROR_CODES[entry.name as keyof typeof AEGIS_ERROR_CODES]).toBe(
        entry.number,
      );
      expect(entry.message.length).toBeGreaterThan(0);
    }
    for (const entry of contract.errorCodes.anchorConstraint) {
      expect(
        ANCHOR_CONSTRAINT_CODES[
          entry.name as keyof typeof ANCHOR_CONSTRAINT_CODES
        ],
      ).toBe(entry.number);
    }
    // Round-trip helper.
    expect(aegisErrorNameFromCode(6001)).toBe("StaleOracleRefused");
    expect(aegisErrorNameFromCode(9999)).toBeUndefined();
  });

  test("PDA seed descriptions and addresses match the SDK derivations", () => {
    expect(contract.pdaSeeds.guardMandate.address).toBe(
      "E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX",
    );
    expect(contract.pdaSeeds.guardMandate.canonicalBump).toBe(254);
    expect(contract.pdaSeeds.guardMandate.seeds).toContain('b"mandate"');
    expect(contract.pdaSeeds.positionHedge.seeds[0]).toBe('b"position"');
    expect(contract.pdaSeeds.positionHedge.example.address).toBe(
      "i2fREumXwoN7MdvY7LWgd4kPs1eJVcWH1gp3ASu8oZA",
    );
    expect(Buffer.from(MANDATE_SEED).toString("utf8")).toBe("mandate");
    expect(Buffer.from(POSITION_SEED).toString("utf8")).toBe("position");
    // v1.0.1 binary hedge PDA matches the published example.
    expect(contract.pdaSeeds.binaryHedge.example.address).toBe(
      "GVke4xkjS95zFsxmcprHKLncFw87ZXHmbgao16UnLG6T",
    );
expect(contract.pdaSeeds.binaryHedge.seeds[0]).toBe('b"binary"');
  });

  test("oracle constants match the SDK config module", () => {
    expect(contract.constants.PYTH_SOL_USD_FEED_ID_HEX).toBe(
      PYTH_SOL_USD_FEED_ID_HEX,
    );
    expect(contract.constants.PYTH_RECEIVER_PROGRAM_ID).toBe(
      PYTH_RECEIVER_ADDRESS,
    );
    expect(contract.constants.MAX_MAX_CONFIDENCE_BPS).toBe(100);
    expect(contract.constants.PRICE_SCALE).toBe("1000000000");
  });

  test("instruction discriminators equal sha256('global:<name>')[:8]", () => {
    expect(contract.instructions.map((ix) => ix.name)).toEqual([
      "initialize_mandate",
      "open_guarded_position",
      "trigger_ember_guard_or_hedge",
      "kill_switch_revoke",
      "set_pause",
      "emergency_close_position",
      "open_binary_hedge",
      "settle_binary_hedge",
      "update_oracle_bounds",
    ]);
    for (const instruction of contract.instructions) {
      const digest = createHash("sha256")
        .update(`global:${instruction.name}`)
        .digest("hex")
        .slice(0, 16);
      expect(instruction.discriminatorHex).toBe(digest);
    }
  });
});

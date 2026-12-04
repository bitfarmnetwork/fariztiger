/**
 * AEGIS-PERP TypeScript SDK — Kit-native, Codama-generated instruction and
 * account layer plus hand-written policy helpers (math, shock simulation,
 * PDAs, oracle capture).
 *
 * The contract for these types is `00_GOVERNANCE/api-contract.json`.
 */

// Configuration (single source of address constants).
export * from "./config/addresses.js";

// Shared payload types — mirrored verbatim in the api contract.
export * from "./types.js";

// Checked math helpers (property-tested against the Rust invariants).
export * from "./math.js";

// Error tables and decoding helpers.
export * from "./errors.js";

// PDA derivation.
export * from "./pdas.js";

// Pyth snapshot capture via Hermes.
export * from "./oracle.js";

// Client-side shock simulation.
export * from "./shock.js";

// High-level Kit client.
export * from "./client.js";

// Codama-generated layer — non-conflicting surfaces are re-exported flat;
// everything else (accounts, pdas, programs, types with clashing names) stays
// available under the `generated` namespace.
export * from "./generated/errors/index.js";
export * from "./generated/events/index.js";
export * from "./generated/instructions/index.js";
export * as generated from "./generated/index.js";

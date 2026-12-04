/**
 * Single typed constants module for every address the SDK touches.
 * Sources are commented per constant; never paste magic bytes elsewhere.
 */
import { address, type Address } from "@solana/kit";

/**
 * aegis-guard program id.
 * Source: deploy keypair generated 2026-12-04 (lives outside the repo at
 * `$AEGIS_PROGRAM_KEYPAIR`); matches `declare_id!` in lib.rs and Anchor.toml.
 */
export const AEGIS_GUARD_PROGRAM_ADDRESS: Address =
  address("HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E");

/**
 * Pyth receiver program — owner of every `PriceUpdateV2` account.
 * Source: `pyth-solana-receiver-sdk` 2.0.0 `declare_id!` (default feature),
 * src/lib.rs.
 */
export const PYTH_RECEIVER_ADDRESS: Address =
  address("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

/**
 * Pyth SOL/USD feed id — 64 lowercase hex chars, no `0x`.
 * Source: https://docs.pyth.network/pro/price-feed-ids — `Crypto.SOL/USD`, verified
 * 2026-12-04 via Hermes price_feeds + symbology API (hermes_id), expo -8. Verified2026-12-04 against Hermes `/v2/price_feeds?query=SOL/USD` and Pyth's symbology API (`pyth.dourolabs.app/v1/symbols` → hermes_id).
 */
export const PYTH_SOL_USD_FEED_ID_HEX =
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

/** PDA seed prefixes — must match the program byte-for-byte. */
export const MANDATE_SEED = new TextEncoder().encode("mandate");
export const POSITION_SEED = new TextEncoder().encode("position");
/** Per-user binary event-hedge PDA prefix (v1.0.1). */
export const BINARY_SEED = new TextEncoder().encode("binary");

/** Devnet RPC endpoint used by scripts and integration tests. */
export const DEVNET_RPC_URL = "https://api.devnet.solana.com";

/** Hermes (Pyth) REST endpoint for price updates. */
export const HERMES_URL = "https://hermes.pyth.network";

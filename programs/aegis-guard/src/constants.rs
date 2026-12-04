//! Protocol constants. Every value is documented with its source or reason.

/// Basis-point denominator: 100% = 10_000 bps.
pub const BPS_DENOMINATOR: u128 = 10_000;

/// `BPS_DENOMINATOR` as `u64` for loss clamps (same value, typed for u64 math).
pub const BPS_DENOMINATOR_U64: u64 = 10_000;

/// Fixed-point scale for on-chain prices (10^9). Chosen to match the Pyth
/// exponent normalisation performed in `oracle.rs` after rescaling.
pub const PRICE_SCALE: u128 = 1_000_000_000;

/// Exponent of `PRICE_SCALE` (10^PRICE_SCALE_EXP).
pub const PRICE_SCALE_EXP: i32 = 9;

/// Seconds in one day — the daily-loss budget window.
pub const SECONDS_PER_DAY: i64 = 86_400;

/// Hard cap on leverage accepted at mandate init. Absolute protocol bound:
/// an admin can never configure leverage above 100x.
pub const MAX_LEVERAGE_CAP: u8 = 100;

// ---------------------------------------------------------------------------
// Hard bounds for mandate parameters (admin cannot set "infinite" values).
// ---------------------------------------------------------------------------

/// Minimum configurable daily loss budget (> 0 so the limit always exists).
pub const MIN_MAX_DAILY_LOSS_BPS: u16 = 1;
/// Maximum configurable daily loss budget (100% of daily exposure base).
pub const MAX_MAX_DAILY_LOSS_BPS: u16 = 10_000;
/// Minimum auto-hedge trigger (> 0 so the threshold always exists).
pub const MIN_AUTO_HEDGE_THRESHOLD_BPS: u16 = 1;
/// Maximum auto-hedge trigger (100% adverse move can never be reached first).
pub const MAX_AUTO_HEDGE_THRESHOLD_BPS: u16 = 10_000;

// ---------------------------------------------------------------------------
// Oracle bounds — fail-closed defaults and admin clamps (skill §2.5).
// ---------------------------------------------------------------------------

/// Default (and init) max price age: 60 seconds.
pub const DEFAULT_MAX_PRICE_AGE_SECONDS: u64 = 60;
/// Hard minimum for `max_price_age_seconds`: an admin cannot set 0/infinite
/// staleness tolerance.
pub const MIN_MAX_PRICE_AGE_SECONDS: u64 = 5;
/// Hard maximum for `max_price_age_seconds`: one hour, no more.
pub const MAX_MAX_PRICE_AGE_SECONDS: u64 = 3_600;

/// Default (and init) max confidence: 100 bps. Prices whose confidence
/// interval exceeds 100 bps are refused (`WideConfidenceRefused`).
pub const DEFAULT_MAX_CONFIDENCE_BPS: u16 = 100;
/// Hard minimum for `max_confidence_bps` (> 0 so the check always exists).
pub const MIN_MAX_CONFIDENCE_BPS: u16 = 1;
/// Hard maximum for `max_confidence_bps` — the mission mandates refusing
/// confidence intervals wider than 100 bps, so the admin can never raise it.
pub const MAX_MAX_CONFIDENCE_BPS: u16 = 100;

// ---------------------------------------------------------------------------
// Pyth feed pinning — the feed id is a program constant, NEVER instruction
// data (skill §2.5 "Never accept a feed ID from instruction args").
// ---------------------------------------------------------------------------

/// Pyth SOL/USD price feed id (hex, 32 bytes, no `0x` prefix).
/// Source: https://pyth.network/developers/price-feed-ids#Solana
pub const PYTH_SOL_USD_FEED_ID_HEX: &str =
    "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

// ---------------------------------------------------------------------------
// PDA seed prefixes — one role per prefix, never shared between a user-scoped
// and a global authority (skill §2.1 PDA authority isolation).
// ---------------------------------------------------------------------------

/// Global mandate singleton seed (`b"mandate"`).
pub const MANDATE_SEED: &[u8] = b"mandate";
/// Per-user position seed (`b"position"`, owner, mandate, position_id).
pub const POSITION_SEED: &[u8] = b"position";
/// Per-user binary event-hedge seed (`b"binary"`, owner, binary_id).
pub const BINARY_SEED: &[u8] = b"binary";

// ---------------------------------------------------------------------------
// Binary Yes/No event hedge — standalone user-scoped instrument (v1.0.1).
// Fixed fail-closed oracle bounds: the binary settle path has NO mandate
// account, so it enforces the mission's hard limits directly: a price older
// than one hour or a confidence interval wider than 100 bps is refused.
// ---------------------------------------------------------------------------

/// Binary settle refuses Pyth prices older than one hour (fail-closed).
pub const BINARY_MAX_PRICE_AGE_SECONDS: u64 = 3_600;
/// Binary settle refuses confidence intervals wider than 100 bps (mission).
pub const BINARY_MAX_CONFIDENCE_BPS: u16 = 100;
/// Minimum time-to-expiry when opening (seconds) — keeps opens well-formed.
pub const BINARY_MIN_TTL_SECONDS: i64 = 30;
/// Maximum time-to-expiry when opening (seconds) — 30 days.
pub const BINARY_MAX_TTL_SECONDS: i64 = 2_592_000;

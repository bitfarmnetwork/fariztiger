//! Pyth pull-oracle access — the ONLY call site of the Pyth SDK in this
//! program (skill §2.5: every price read fails closed; no fallback price, no
//! last-good cache, no admin override, no TWAP substitution).
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::error::GetPriceError;
use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, FeedId, PriceUpdateV2};

use crate::constants::{
    BPS_DENOMINATOR, PRICE_SCALE_EXP, PYTH_SOL_USD_FEED_ID_HEX,
};
use crate::errors::ErrorCode;
use crate::state::GuardMandate;

/// A verified, fresh, confidence-bounded price normalised to `PRICE_SCALE`.
pub struct OraclePrice {
    /// Price scaled to 10^9, always > 0.
    pub price_scaled: u64,
    /// Confidence interval in basis points of the price.
    pub confidence_bps: u128,
    /// Pyth publish time (unix seconds).
    pub publish_time: i64,
}

/// Resolve the program's pinned feed id from the compile-time constant.
/// Feed ids never come from instruction arguments (skill §2.5).
pub fn pinned_feed_id() -> Result<FeedId> {
    get_feed_id_from_hex(PYTH_SOL_USD_FEED_ID_HEX)
        .map_err(|_| error!(ErrorCode::InvalidParameter))
}

/// Read a `PriceUpdateV2` account fail-closed.
///
/// Refuses, in order:
/// 1. stale data / unverified (non-Full) data → `StaleOracleRefused`;
/// 2. feed id mismatch → `OracleFeedMismatch`;
/// 3. non-positive price → `InvalidOraclePrice`;
/// 4. confidence wider than the mandate bound → `WideConfidenceRefused`.
///
/// `PriceUpdateV2` is an Anchor account whose owner is the Pyth receiver
/// program — accounts not owned by it are rejected by the constraint layer
/// before this function runs.
pub fn read_price_fail_closed(
    price_update: &Account<PriceUpdateV2>,
    mandate: &GuardMandate,
    clock: &Clock,
) -> Result<OraclePrice> {
    read_price_with_bounds(
        price_update,
        &mandate.pyth_feed_id,
        mandate.max_price_age_seconds,
        mandate.max_confidence_bps,
        clock,
    )
}

/// Fail-closed read with explicit bounds — used by the mandate path above and
/// by the standalone binary settle path (which has no mandate account and
/// therefore pins the mission's hard limits: 3600 s age, 100 bps confidence).
pub fn read_price_with_bounds(
    price_update: &Account<PriceUpdateV2>,
    pyth_feed_id: &[u8; 32],
    max_price_age_seconds: u64,
    max_confidence_bps: u16,
    clock: &Clock,
) -> Result<OraclePrice> {
    // Full Wormhole verification + freshness + feed pinning are enforced by
    // the SDK here. There is no unchecked path in this program.
    let price = price_update
        .get_price_no_older_than(clock, max_price_age_seconds, pyth_feed_id)
        .map_err(|price_error| match price_error {
            // Feed pinned by the caller does not match the account's feed.
            GetPriceError::MismatchedFeedId => error!(ErrorCode::OracleFeedMismatch),
            // Stale, or verification level below Full — fail closed.
            GetPriceError::PriceTooOld | GetPriceError::InsufficientVerificationLevel => {
                error!(ErrorCode::StaleOracleRefused)
            }
            // Remaining variants are unreachable with a pinned constant feed;
            // still fail closed rather than guess.
            _ => error!(ErrorCode::StaleOracleRefused),
        })?;

    require!(price.price > 0, ErrorCode::InvalidOraclePrice);

    // price > 0 already required — narrow explicitly (no `as` casts).
    let price_magnitude = u64::try_from(price.price)
        .map_err(|_| error!(ErrorCode::InvalidOraclePrice))?;
    // confidence_bps = conf * 10_000 / price   (checked, u128 intermediates)
    let confidence_bps = u128::from(price.conf)
        .checked_mul(BPS_DENOMINATOR)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?
        .checked_div(u128::from(price_magnitude))
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    require!(
        confidence_bps <= u128::from(max_confidence_bps),
        ErrorCode::WideConfidenceRefused
    );

    let price_scaled = scale_to_price_scale(price.price, price.exponent)?;
    Ok(OraclePrice {
        price_scaled,
        confidence_bps,
        publish_time: price.publish_time,
    })
}

/// Convert a raw Pyth price (integer with `expo`) to `PRICE_SCALE` (10^9)
/// fixed point. Floors — never overstates a mark price.
pub fn scale_to_price_scale(raw_price: i64, expo: i32) -> Result<u64> {
    require!(raw_price > 0, ErrorCode::InvalidOraclePrice);
    // Bound the exponent so 10^|delta| fits i128 with headroom.
    require!((-18..=9).contains(&expo), ErrorCode::InvalidOraclePrice);

    let delta = PRICE_SCALE_EXP
        .checked_add(expo)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    let scaled = if delta >= 0 {
        let factor = 10i128
            .checked_pow(delta as u32)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
        (raw_price as i128).checked_mul(factor)
    } else {
        let factor = 10i128
            .checked_pow((-delta) as u32)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
        (raw_price as i128).checked_div(factor)
    }
    .ok_or_else(|| error!(ErrorCode::MathOverflow))?;

    u64::try_from(scaled).map_err(|_| error!(ErrorCode::CastOverflow))
}

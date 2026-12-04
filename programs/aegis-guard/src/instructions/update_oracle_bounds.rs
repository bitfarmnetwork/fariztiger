//! `update_oracle_bounds` — reversible admin update of the oracle freshness
//! and confidence bounds, clamped to hard min/max constants (skill §2.5: an
//! admin can never set the bounds to "infinite").
use anchor_lang::prelude::*;

use crate::constants::{
    MANDATE_SEED, MAX_MAX_CONFIDENCE_BPS, MAX_MAX_PRICE_AGE_SECONDS,
    MIN_MAX_CONFIDENCE_BPS, MIN_MAX_PRICE_AGE_SECONDS,
};
use crate::errors::ErrorCode;
use crate::events::OracleBoundsUpdated;
use crate::state::GuardMandate;

#[derive(Accounts)]
pub struct UpdateOracleBoundsAccountConstraints<'info> {
    /// Mandate authority — refuses after the kill switch (`AlreadyRevoked`).
    pub authority: Signer<'info>,

    /// Global mandate singleton (`has_one = authority`).
    #[account(
        mut,
        seeds = [MANDATE_SEED],
        bump = mandate.bump,
        has_one = authority
    )]
    pub mandate: Account<'info, GuardMandate>,
}

pub fn handle_update_oracle_bounds(
    context: Context<UpdateOracleBoundsAccountConstraints>,
    max_price_age_seconds: u64,
    max_confidence_bps: u16,
) -> Result<()> {
    let clock = Clock::get()?;
    let mandate = &mut context.accounts.mandate;
    require!(!mandate.revoked, ErrorCode::AlreadyRevoked);

    // Hard clamps: 5s ≤ age ≤ 1h, 1 ≤ confidence ≤ 100 bps.
    require!(
        (MIN_MAX_PRICE_AGE_SECONDS..=MAX_MAX_PRICE_AGE_SECONDS).contains(&max_price_age_seconds),
        ErrorCode::InvalidParameter
    );
    require!(
        (MIN_MAX_CONFIDENCE_BPS..=MAX_MAX_CONFIDENCE_BPS).contains(&max_confidence_bps),
        ErrorCode::InvalidParameter
    );

    mandate.max_price_age_seconds = max_price_age_seconds;
    mandate.max_confidence_bps = max_confidence_bps;

    emit!(OracleBoundsUpdated {
        authority: mandate.authority,
        max_price_age_seconds,
        max_confidence_bps,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

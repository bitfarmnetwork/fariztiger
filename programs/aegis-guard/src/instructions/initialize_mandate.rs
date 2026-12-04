//! `initialize_mandate` — create the global guard mandate exactly once.
use anchor_lang::prelude::*;

use crate::constants::{
    DEFAULT_MAX_CONFIDENCE_BPS, DEFAULT_MAX_PRICE_AGE_SECONDS, MANDATE_SEED,
    MAX_AUTO_HEDGE_THRESHOLD_BPS, MAX_LEVERAGE_CAP, MAX_MAX_DAILY_LOSS_BPS,
    MIN_AUTO_HEDGE_THRESHOLD_BPS, MIN_MAX_DAILY_LOSS_BPS, SECONDS_PER_DAY,
};
use crate::errors::ErrorCode;
use crate::events::MandateInitialized;
use crate::oracle;
use crate::state::GuardMandate;

#[derive(Accounts)]
pub struct InitializeMandateAccountConstraints<'info> {
    /// Future admin of this mandate. Pays the rent.
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Global mandate singleton — one PDA, one role (skill §2.1).
    /// Re-initialisation is refused by `init` (AccountAlreadyInitialized).
    #[account(
        init,
        payer = authority,
        space = GuardMandate::DISCRIMINATOR.len() + GuardMandate::INIT_SPACE,
        seeds = [MANDATE_SEED],
        bump
    )]
    pub mandate: Account<'info, GuardMandate>,

    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_mandate(
    context: Context<InitializeMandateAccountConstraints>,
    max_daily_loss_bps: u16,
    max_leverage: u8,
    auto_hedge_threshold_bps: u16,
) -> Result<()> {
    // Hard bounds — an admin cannot configure a disabled or infinite limit.
    require!(
        (MIN_MAX_DAILY_LOSS_BPS..=MAX_MAX_DAILY_LOSS_BPS).contains(&max_daily_loss_bps),
        ErrorCode::InvalidParameter
    );
    require!(
        (1..=MAX_LEVERAGE_CAP).contains(&max_leverage),
        ErrorCode::InvalidParameter
    );
    require!(
        (MIN_AUTO_HEDGE_THRESHOLD_BPS..=MAX_AUTO_HEDGE_THRESHOLD_BPS)
            .contains(&auto_hedge_threshold_bps),
        ErrorCode::InvalidParameter
    );

    // Feed id pinned from a program constant — never from instruction args.
    let pyth_feed_id = oracle::pinned_feed_id()?;

    let clock = Clock::get()?;
    let mandate = &mut context.accounts.mandate;
    mandate.authority = context.accounts.authority.key();
    mandate.paused = false;
    mandate.revoked = false;
    mandate.max_daily_loss_bps = max_daily_loss_bps;
    mandate.max_leverage = max_leverage;
    mandate.auto_hedge_threshold_bps = auto_hedge_threshold_bps;
    mandate.pyth_feed_id = pyth_feed_id;
    mandate.max_price_age_seconds = DEFAULT_MAX_PRICE_AGE_SECONDS;
    mandate.max_confidence_bps = DEFAULT_MAX_CONFIDENCE_BPS;
    mandate.position_count = 0;
    mandate.realized_loss_bps_today = 0;
    mandate.day_index = u64::try_from(clock.unix_timestamp / SECONDS_PER_DAY)
        .map_err(|_| error!(ErrorCode::CastOverflow))?;
    mandate.bump = context.bumps.mandate;

    emit!(MandateInitialized {
        authority: mandate.authority,
        max_daily_loss_bps: mandate.max_daily_loss_bps,
        max_leverage: mandate.max_leverage,
        auto_hedge_threshold_bps: mandate.auto_hedge_threshold_bps,
        pyth_feed_id: mandate.pyth_feed_id,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

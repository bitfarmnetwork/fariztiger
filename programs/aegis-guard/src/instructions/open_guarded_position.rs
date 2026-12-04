//! `open_guarded_position` — open a guarded position under the mandate's
//! risk limits. Risk-increasing: refused while paused or revoked.
use anchor_lang::prelude::*;

use crate::constants::{MANDATE_SEED, MAX_LEVERAGE_CAP, POSITION_SEED, SECONDS_PER_DAY};
use crate::errors::ErrorCode;
use crate::events::PositionOpened;
use crate::math;
use crate::state::{GuardMandate, PositionHedge, PositionStatus, Side};

#[derive(Accounts)]
pub struct OpenGuardedPositionAccountConstraints<'info> {
    /// Position owner. Signs and pays the rent.
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Global mandate singleton.
    #[account(
        mut,
        seeds = [MANDATE_SEED],
        bump = mandate.bump
    )]
    pub mandate: Account<'info, GuardMandate>,

    /// New position PDA. The id seed is the mandate's *current* counter, so
    /// every position address is unique and deterministic.
    #[account(
        init,
        payer = owner,
        space = PositionHedge::DISCRIMINATOR.len() + PositionHedge::INIT_SPACE,
        seeds = [
            POSITION_SEED,
            owner.key().as_ref(),
            mandate.key().as_ref(),
            &mandate.position_count.to_le_bytes()
        ],
        bump
    )]
    pub position: Account<'info, PositionHedge>,

    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_open_guarded_position(
    context: Context<OpenGuardedPositionAccountConstraints>,
    side: Side,
    size: u64,
    entry_price: u64,
    stop_loss_price: u64,
) -> Result<()> {
    let clock = Clock::get()?;
    let mandate = &mut context.accounts.mandate;

    // Risk-increasing path: hard-stopped while paused OR revoked.
    require!(
        !mandate.paused && !mandate.revoked,
        ErrorCode::ProtocolHalted
    );

    // Roll the daily-loss budget when the day changes.
    let day_index = u64::try_from(clock.unix_timestamp / SECONDS_PER_DAY)
        .map_err(|_| error!(ErrorCode::CastOverflow))?;
    if mandate.day_index != day_index {
        mandate.day_index = day_index;
        mandate.realized_loss_bps_today = 0;
    }
    require!(
        mandate.realized_loss_bps_today < u64::from(mandate.max_daily_loss_bps),
        ErrorCode::DailyLossLimitExceeded
    );

    // Parameter sanity.
    require!(size > 0, ErrorCode::ZeroAmount);
    require!(entry_price > 0, ErrorCode::InvalidParameter);
    require!(stop_loss_price > 0, ErrorCode::InvalidStopLoss);
    match side {
        Side::Long => require!(
            stop_loss_price < entry_price,
            ErrorCode::InvalidStopLoss
        ),
        Side::Short => require!(
            stop_loss_price > entry_price,
            ErrorCode::InvalidStopLoss
        ),
    }

    // Notional = margin × max_leverage — checked; `u64::MAX` size overflows
    // into `MathOverflow` (never a panic).
    let _notional = math::checked_mul_u64(size, u64::from(mandate.max_leverage))?;
    require!(
        mandate.max_leverage <= MAX_LEVERAGE_CAP,
        ErrorCode::InvalidParameter
    );

    let position_id = mandate.position_count;
    let position = &mut context.accounts.position;
    position.owner = context.accounts.owner.key();
    position.mandate = mandate.key();
    position.position_id = position_id;
    position.side = side;
    position.status = PositionStatus::Open;
    position.size = size;
    position.entry_price = entry_price;
    position.stop_loss_price = stop_loss_price;
    position.opened_at_timestamp = clock.unix_timestamp;
    position.stopped_at_price = None;
    position.hedge_notional = None;
    position.hedge_outcome = None;
    position.bump = context.bumps.position;

    mandate.position_count = mandate
        .position_count
        .checked_add(1)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;

    emit!(PositionOpened {
        owner: position.owner,
        position_id,
        side,
        size,
        entry_price,
        stop_loss_price,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

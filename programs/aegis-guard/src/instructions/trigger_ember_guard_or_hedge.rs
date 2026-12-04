//! `trigger_ember_guard_or_hedge` — permissionless protective crank.
//!
//! Reads the live Pyth price fail-closed, then:
//! * price through the protective stop  → execute the stop (loss booked);
//! * adverse move ≥ auto-hedge threshold → execute the binary `Yes`/`No` hedge;
//! * otherwise                          → observe and succeed (no state change).
//!
//! Risk-reducing by construction, so it stays available while paused and even
//! after the kill switch: protective instructions must never trap users.
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::{BPS_DENOMINATOR_U64, MANDATE_SEED, POSITION_SEED};
use crate::errors::ErrorCode;
use crate::events::{BinaryHedgeExecuted, EmberGuardObserved, ProtectiveStopExecuted};
use crate::math;
use crate::oracle;
use crate::state::{GuardMandate, HedgeOutcome, PositionHedge, PositionStatus, Side};

#[derive(Accounts)]
pub struct TriggerEmberGuardOrHedgeAccountConstraints<'info> {
    /// Permissionless crank — anyone may execute a protective instruction.
    pub crank: Signer<'info>,

    /// Global mandate singleton (mut: books the daily loss on a stop).
    #[account(
        mut,
        seeds = [MANDATE_SEED],
        bump = mandate.bump
    )]
    pub mandate: Account<'info, GuardMandate>,

    /// CHECK: used only as the position PDA seed source; its key must equal
    /// `position.owner` (enforced below) and the seeds constraint pins it.
    pub position_owner: UncheckedAccount<'info>,

    /// The guarded position to protect.
    #[account(
        mut,
        seeds = [
            POSITION_SEED,
            position_owner.key().as_ref(),
            mandate.key().as_ref(),
            &position.position_id.to_le_bytes()
        ],
        bump = position.bump,
        has_one = mandate,
        constraint = position.owner == position_owner.key() @ ErrorCode::Unauthorized
    )]
    pub position: Account<'info, PositionHedge>,

    /// Live Pyth `PriceUpdateV2`. Owner must be the Pyth receiver program
    /// (enforced by the Anchor account type) and the feed id is pinned in the
    /// mandate — never taken from this account's data at instruction level.
    pub price_update: Account<'info, PriceUpdateV2>,
}

pub fn handle_trigger_ember_guard_or_hedge(context: Context<TriggerEmberGuardOrHedgeAccountConstraints>) -> Result<()> {
    let clock = Clock::get()?;

    // Single fail-closed read path (skill §2.5).
    let oracle_price = oracle::read_price_fail_closed(
        &context.accounts.price_update,
        &context.accounts.mandate,
        &clock,
    )?;

    let position = &mut context.accounts.position;
    require!(position.status == PositionStatus::Open, ErrorCode::PositionNotActive);

    let mandate = &mut context.accounts.mandate;
    let entry_price = position.entry_price;
    let current_price = oracle_price.price_scaled;
    let stop_loss_price = position.stop_loss_price;

    // Direction-aware adverse move from entry, in bps (0 when in profit).
    let adverse_move_bps = match position.side {
        Side::Long if current_price < entry_price => {
            math::downside_move_bps(entry_price, current_price)?
        }
        Side::Short if current_price > entry_price => {
            math::upside_move_bps(entry_price, current_price)?
        }
        _ => 0,
    };

    // 1) Protective stop: price through the stop level.
    let stop_hit = match position.side {
        Side::Long => current_price <= stop_loss_price,
        Side::Short => current_price >= stop_loss_price,
    };
    if stop_hit {
        // Fill assumed at the stop price: loss = entry → stop distance,
        // clamped at 100% of the position's margin.
        let stop_loss_distance = match position.side {
            Side::Long => math::downside_move_bps(entry_price, stop_loss_price)?,
            Side::Short => math::upside_move_bps(entry_price, stop_loss_price)?,
        };
        let loss_bps = stop_loss_distance.min(BPS_DENOMINATOR_U64);
        mandate.realized_loss_bps_today = mandate
            .realized_loss_bps_today
            .checked_add(loss_bps)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;

        position.status = PositionStatus::Stopped;
        position.stopped_at_price = Some(stop_loss_price);

        emit!(ProtectiveStopExecuted {
            owner: position.owner,
            position_id: position.position_id,
            stopped_at_price: stop_loss_price,
            loss_bps,
            oracle_price_scaled: current_price,
            timestamp: clock.unix_timestamp,
        });
        return Ok(());
    }

    // 2) Binary event hedge when the adverse move reaches the threshold.
    if adverse_move_bps >= u64::from(mandate.auto_hedge_threshold_bps) {
        let hedge_notional = math::checked_mul_u64(position.size, u64::from(mandate.max_leverage))?;
        // Hedge the exposure: a long is hedged by buying `No`, a short by
        // buying `Yes` on the binary event.
        let hedge_outcome = match position.side {
            Side::Long => HedgeOutcome::No,
            Side::Short => HedgeOutcome::Yes,
        };
        position.status = PositionStatus::Hedged;
        position.hedge_notional = Some(hedge_notional);
        position.hedge_outcome = Some(hedge_outcome);

        emit!(BinaryHedgeExecuted {
            owner: position.owner,
            position_id: position.position_id,
            hedge_outcome,
            hedge_notional,
            trigger_move_bps: adverse_move_bps,
            oracle_price_scaled: current_price,
            timestamp: clock.unix_timestamp,
        });
        return Ok(());
    }

    // 3) Within bounds — observe, emit, succeed.
    emit!(EmberGuardObserved {
        owner: position.owner,
        position_id: position.position_id,
        oracle_price_scaled: current_price,
        adverse_move_bps,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

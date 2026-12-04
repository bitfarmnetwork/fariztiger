//! `emergency_close_position` — owner exit without any oracle dependency (v1.0.1).
//!
//! The owner can close their guarded position and reclaim the account's
//! lamports (rent) at any time — while the oracle is stale, while the
//! mandate is paused, even after the kill switch. There is deliberately NO
//! `PriceUpdateV2` account in this instruction's layout: the compile-time
//! account list proves there is nothing to wait on. Protective exits must
//! never trap users (skill §2.5 / Tray 2 gap 1).
use anchor_lang::prelude::*;

use crate::constants::{MANDATE_SEED, POSITION_SEED};
use crate::errors::ErrorCode;
use crate::events::EmergencyPositionClosed;
use crate::state::{GuardMandate, PositionHedge};

#[derive(Accounts)]
#[instruction(position_id: u64)]
pub struct EmergencyClosePositionAccountConstraints<'info> {
    /// Position owner. Signs; receives the reclaimed lamports.
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Global mandate singleton — seed source only. `revoked`/`paused` are
    /// intentionally NOT checked: an owner's exit is never gated.
    #[account(
        seeds = [MANDATE_SEED],
        bump = mandate.bump
    )]
    pub mandate: Account<'info, GuardMandate>,

    /// The position to close. `close = owner` reclaims every lamport on the
    /// account (rent) to the owner in this same transaction.
    #[account(
        mut,
        close = owner,
        has_one = owner @ ErrorCode::Unauthorized,
        seeds = [
            POSITION_SEED,
            owner.key().as_ref(),
            mandate.key().as_ref(),
            &position_id.to_le_bytes()
        ],
        bump = position.bump,
        has_one = mandate
    )]
    pub position: Account<'info, PositionHedge>,
}

pub fn handle_emergency_close_position(
    context: Context<EmergencyClosePositionAccountConstraints>,
    position_id: u64,
) -> Result<()> {
    let clock = Clock::get()?;
    let position = &context.accounts.position;
    let status_before = position.status;
    let position_id_on_chain = position.position_id;
    // `close = owner` runs after the handler: the account's full lamport
    // balance lands on the owner's key at the end of this instruction.
    let reclaimed_lamports = position.to_account_info().lamports();

    emit!(EmergencyPositionClosed {
        owner: context.accounts.owner.key(),
        position_id: position_id_on_chain,
        status_before,
        reclaimed_lamports,
        timestamp: clock.unix_timestamp,
    });

    // Silence unused-variable lint: position_id is validated by the seeds
    // constraint above (it must equal position.position_id for the PDA to
    // resolve) — recording it keeps the handler explicit.
    let _ = position_id;
    Ok(())
}

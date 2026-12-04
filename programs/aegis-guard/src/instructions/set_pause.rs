//! `set_pause` — reversible admin pause. Blocks risk-increasing instructions
//! only; protective instructions keep running so funds are never trapped.
use anchor_lang::prelude::*;

use crate::constants::MANDATE_SEED;
use crate::errors::ErrorCode;
use crate::events::PauseToggled;
use crate::state::GuardMandate;

#[derive(Accounts)]
pub struct SetPauseAccountConstraints<'info> {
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

pub fn handle_set_pause(context: Context<SetPauseAccountConstraints>, paused: bool) -> Result<()> {
    let clock = Clock::get()?;
    let mandate = &mut context.accounts.mandate;
    require!(!mandate.revoked, ErrorCode::AlreadyRevoked);

    mandate.paused = paused;
    emit!(PauseToggled {
        authority: mandate.authority,
        paused,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

//! `kill_switch_revoke` — single-transaction immediate halt & authority
//! revocation. Idempotent refusal: a second attempt fails `AlreadyRevoked`.
use anchor_lang::prelude::*;

use crate::constants::MANDATE_SEED;
use crate::errors::ErrorCode;
use crate::events::KillSwitchActivated;
use crate::state::GuardMandate;

#[derive(Accounts)]
pub struct KillSwitchRevokeAccountConstraints<'info> {
    /// Current mandate authority — the only account that can pull the switch.
    #[account(mut)]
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

pub fn handle_kill_switch_revoke(context: Context<KillSwitchRevokeAccountConstraints>) -> Result<()> {
    let clock = Clock::get()?;
    let mandate = &mut context.accounts.mandate;
    require!(!mandate.revoked, ErrorCode::AlreadyRevoked);

    // Immediate halt of every risk-increasing instruction, and permanent
    // revocation of admin authority (set_pause / update_oracle_bounds refuse
    // once revoked; there is no un-revoke instruction).
    mandate.paused = true;
    mandate.revoked = true;

    emit!(KillSwitchActivated {
        authority: mandate.authority,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}

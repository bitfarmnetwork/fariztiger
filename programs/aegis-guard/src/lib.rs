//! AEGIS-PERP — non-custodial perpetuals & binary event-hedge risk guard.
//!
//! The protocol never custody user funds: it tracks guarded positions, reads a
//! live Pyth price fail-closed, and executes protective stops or binary
//! `Yes`/`No` event hedges when thresholds are breached. A single kill switch
//! halts risk-increasing instructions and revokes admin authority.
use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod oracle;
pub mod state;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E");

#[program]
pub mod aegis_guard {
    use super::*;

    /// Create the global guard mandate (risk configuration) exactly once.
    pub fn initialize_mandate(
        context: Context<InitializeMandateAccountConstraints>,
        max_daily_loss_bps: u16,
        max_leverage: u8,
        auto_hedge_threshold_bps: u16,
    ) -> Result<()> {
        instructions::initialize_mandate::handle_initialize_mandate(
            context,
            max_daily_loss_bps,
            max_leverage,
            auto_hedge_threshold_bps,
        )
    }

    /// Open a guarded position under the mandate's risk limits.
    pub fn open_guarded_position(
        context: Context<OpenGuardedPositionAccountConstraints>,
        side: Side,
        size: u64,
        entry_price: u64,
        stop_loss_price: u64,
    ) -> Result<()> {
        instructions::open_guarded_position::handle_open_guarded_position(context, side, size, entry_price, stop_loss_price)
    }

    /// Permissionless crank: read the live Pyth price fail-closed, then execute
    /// the protective stop or the binary event hedge if a threshold is breached.
    /// Refuses (`StaleOracleRefused` / `WideConfidenceRefused`) rather than
    /// guessing when oracle data is unusable.
    pub fn trigger_ember_guard_or_hedge(
        context: Context<TriggerEmberGuardOrHedgeAccountConstraints>,
    ) -> Result<()> {
        instructions::trigger_ember_guard_or_hedge::handle_trigger_ember_guard_or_hedge(context)
    }

    /// Single-transaction immediate halt: pause all risk-increasing
    /// instructions and permanently revoke admin authority.
    pub fn kill_switch_revoke(
        context: Context<KillSwitchRevokeAccountConstraints>,
    ) -> Result<()> {
        instructions::kill_switch_revoke::handle_kill_switch_revoke(context)
    }

    /// Reversible admin pause (risk-increasing instructions only; protective
    /// instructions keep running so funds are never trapped).
    pub fn set_pause(
        context: Context<SetPauseAccountConstraints>,
        paused: bool,
    ) -> Result<()> {
        instructions::set_pause::handle_set_pause(context, paused)
    }

    /// Reversible admin update of the oracle freshness/confidence bounds,
    /// clamped to hard min/max constants so an admin cannot disable them.
    pub fn update_oracle_bounds(
        context: Context<UpdateOracleBoundsAccountConstraints>,
        max_price_age_seconds: u64,
        max_confidence_bps: u16,
    ) -> Result<()> {
        instructions::update_oracle_bounds::handle_update_oracle_bounds(context, max_price_age_seconds, max_confidence_bps)
    }
}

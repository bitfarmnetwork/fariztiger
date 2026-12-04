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

    /// Owner emergency exit (v1.0.1): close the position and reclaim its
    /// lamports with NO oracle account in the instruction layout — never
    /// trapped by `StaleOracleRefused`, pause, or the kill switch.
    pub fn emergency_close_position(
        context: Context<EmergencyClosePositionAccountConstraints>,
        position_id: u64,
    ) -> Result<()> {
        instructions::emergency_close_position::handle_emergency_close_position(context, position_id)
    }

    /// Open a standalone binary `Yes`/`No` event hedge staked against the
    /// pinned Pyth feed with a price target and expiry (v1.0.1). User-scoped:
    /// no mandate gate, so it stays available when the mandate is halted.
    pub fn open_binary_hedge(
        context: Context<OpenBinaryHedgeAccountConstraints>,
        binary_id: u64,
        side: HedgeOutcome,
        target_price: u64,
        expiry_timestamp: i64,
        collateral_lamports: u64,
    ) -> Result<()> {
        instructions::open_binary_hedge::handle_open_binary_hedge(
            context,
            binary_id,
            side,
            target_price,
            expiry_timestamp,
            collateral_lamports,
        )
    }

    /// Settle an expired binary hedge deterministically against the live Pyth
    /// price — fail-closed (stale >3600 s, confidence >100 bps, wrong feed or
    /// non-positive price refuse and keep the stake locked for retry).
    pub fn settle_binary_hedge(
        context: Context<SettleBinaryHedgeAccountConstraints>,
        binary_id: u64,
    ) -> Result<()> {
        instructions::settle_binary_hedge::handle_settle_binary_hedge(context, binary_id)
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

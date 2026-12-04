//! On-chain events emitted for every state transition.
use anchor_lang::prelude::*;

use crate::state::{HedgeOutcome, PositionStatus, Side};

#[event]
pub struct MandateInitialized {
    pub authority: Pubkey,
    pub max_daily_loss_bps: u16,
    pub max_leverage: u8,
    pub auto_hedge_threshold_bps: u16,
    pub pyth_feed_id: [u8; 32],
    pub timestamp: i64,
}

#[event]
pub struct PositionOpened {
    pub owner: Pubkey,
    pub position_id: u64,
    pub side: Side,
    pub size: u64,
    pub entry_price: u64,
    pub stop_loss_price: u64,
    pub timestamp: i64,
}

#[event]
pub struct ProtectiveStopExecuted {
    pub owner: Pubkey,
    pub position_id: u64,
    pub stopped_at_price: u64,
    pub loss_bps: u64,
    pub oracle_price_scaled: u64,
    pub timestamp: i64,
}

#[event]
pub struct BinaryHedgeExecuted {
    pub owner: Pubkey,
    pub position_id: u64,
    /// Binary outcome the hedge buys: `No` hedges a long, `Yes` hedges a short.
    pub hedge_outcome: HedgeOutcome,
    pub hedge_notional: u64,
    pub trigger_move_bps: u64,
    pub oracle_price_scaled: u64,
    pub timestamp: i64,
}

#[event]
pub struct EmberGuardObserved {
    pub owner: Pubkey,
    pub position_id: u64,
    pub oracle_price_scaled: u64,
    pub adverse_move_bps: u64,
    pub timestamp: i64,
}

#[event]
pub struct KillSwitchActivated {
    pub authority: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct PauseToggled {
    pub authority: Pubkey,
    pub paused: bool,
    pub timestamp: i64,
}

#[event]
pub struct OracleBoundsUpdated {
    pub authority: Pubkey,
    pub max_price_age_seconds: u64,
    pub max_confidence_bps: u16,
    pub timestamp: i64,
}

#[event]
pub struct EmergencyPositionClosed {
    pub owner: Pubkey,
    pub position_id: u64,
    /// Status at close (`Open`, `Stopped` or `Hedged`) — no oracle was read.
    pub status_before: PositionStatus,
    /// Lamports reclaimed by the owner (rent for the closed account).
    pub reclaimed_lamports: u64,
    pub timestamp: i64,
}

#[event]
pub struct BinaryHedgeOpened {
    pub owner: Pubkey,
    pub binary_id: u64,
    pub side: HedgeOutcome,
    pub target_price: u64,
    pub expiry_timestamp: i64,
    pub collateral_lamports: u64,
    pub timestamp: i64,
}

#[event]
pub struct BinaryHedgeSettled {
    pub owner: Pubkey,
    pub binary_id: u64,
    pub side: HedgeOutcome,
    pub won: bool,
    pub settled_price: u64,
    /// Lamports returned to the owner (stake refund when `won`).
    pub refunded_lamports: u64,
    /// Lamports forfeited to the mandate escrow when `!won`.
    pub forfeited_lamports: u64,
    pub timestamp: i64,
}

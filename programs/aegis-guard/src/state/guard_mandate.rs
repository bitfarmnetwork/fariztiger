//! Global guard mandate — the protocol's risk configuration singleton.
use anchor_lang::prelude::*;

/// PDA: `seeds = [b"mandate"]`.
///
/// Holds the risk limits, the pinned Pyth feed, oracle bounds, the pause/kill
/// switch flags and the daily-loss ledger. One PDA, one role (skill §2.1).
#[account]
#[derive(InitSpace)]
pub struct GuardMandate {
    /// Admin authority (revoked permanently by the kill switch).
    pub authority: Pubkey,
    /// Reversible pause — blocks risk-increasing instructions only.
    pub paused: bool,
    /// Permanent kill-switch revocation — blocks risk-increasing instructions
    /// AND every admin instruction.
    pub revoked: bool,
    /// Daily loss budget in bps of the exposure base.
    pub max_daily_loss_bps: u16,
    /// Maximum leverage for positions opened under this mandate (≤ 100).
    pub max_leverage: u8,
    /// Adverse move (bps of entry) that triggers the binary event hedge.
    pub auto_hedge_threshold_bps: u16,
    /// Pinned Pyth feed id — set from a program constant at init, never from
    /// instruction args.
    pub pyth_feed_id: [u8; 32],
    /// Oracle freshness bound: refuse prices older than this (fail closed).
    pub max_price_age_seconds: u64,
    /// Oracle confidence bound: refuse confidence intervals wider than this
    /// many bps (mission: > 100 bps refused).
    pub max_confidence_bps: u16,
    /// Monotonic position counter — also the next position's PDA seed.
    pub position_count: u64,
    /// Sum of stopped-position loss bps accrued during `day_index`.
    pub realized_loss_bps_today: u64,
    /// `unix_timestamp / 86400` at init or last roll — resets the daily budget.
    pub day_index: u64,
    /// Canonical PDA bump, saved at init and never re-derived.
    pub bump: u8,
}

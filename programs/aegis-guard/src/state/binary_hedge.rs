//! Standalone binary `Yes`/`No` event hedge (v1.0.1).
//!
//! User-scoped and non-mandate: the account only ever holds the staker's own
//! collateral (rent + stake), so it works even while the global mandate is
//! paused or revoked — users are never trapped. Settlement reads the pinned
//! Pyth feed fail-closed (stale / wide confidence / wrong feed → refuse and
//! keep the stake locked rather than guess).
use anchor_lang::prelude::*;

use crate::state::HedgeOutcome;

/// Lifecycle of a binary event hedge.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug)]
pub enum BinaryStatus {
    /// Open, collateral staked, awaiting expiry + settlement.
    Open,
    /// Settled: the staked side won — stake refunded to the owner.
    SettledWon,
    /// Settled: the staked side lost — stake forfeited to the mandate escrow.
    SettledLost,
}

/// PDA: `seeds = [b"binary", owner, binary_id.to_le_bytes()]`.
///
/// Holds rent + stake lamports (the only funds the program ever custodies for
/// a user). `collateral_lamports` records the stake; the account's lamports
/// are always `rent + remaining stake`.
#[account]
#[derive(InitSpace)]
pub struct BinaryHedge {
    /// Hedge owner (signer for open/settle; identity check for close).
    pub owner: Pubkey,
    /// Monotonic per-owner id — also the last PDA seed component.
    pub binary_id: u64,
    /// Which outcome the owner staked on.
    pub side: HedgeOutcome,
    /// Pinned Pyth feed (copied from the program constant at open, never an arg).
    pub pyth_feed_id: [u8; 32],
    /// Price threshold the outcome resolves against, normalised to `PRICE_SCALE`.
    /// `Yes` wins when the settle price ≥ target; `No` wins when it is below.
    pub target_price: u64,
    /// Unix timestamp after which settlement is allowed.
    pub expiry_timestamp: i64,
    /// Stake in lamports (recorded; actual lamports = rent + stake).
    pub collateral_lamports: u64,
    /// Unix timestamp of open.
    pub opened_at_timestamp: i64,
    pub status: BinaryStatus,
    /// Price (PRICE_SCALE) recorded at settlement; `None` while unsettled.
    pub settled_price: Option<u64>,
    /// Unix timestamp of settlement; `None` while unsettled.
    pub settled_at_timestamp: Option<i64>,
    /// Canonical PDA bump, saved at init.
    pub bump: u8,
}

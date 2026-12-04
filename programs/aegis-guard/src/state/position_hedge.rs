//! Per-user guarded position with its protective stop and binary hedge state.
use anchor_lang::prelude::*;

/// Which way the position profits.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug)]
pub enum Side {
    Long,
    Short,
}

/// Lifecycle of a position.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug)]
pub enum PositionStatus {
    /// Open and guarded.
    Open,
    /// Protective stop executed at `stopped_at_price`.
    Stopped,
    /// Binary `Yes`/`No` event hedge executed.
    Hedged,
}

/// Binary event outcome the hedge takes (the opposite of the position's
/// exposure: a long is hedged by buying `No`, a short by buying `Yes`).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug)]
pub enum HedgeOutcome {
    Yes,
    No,
}

/// PDA: `seeds = [b"position", owner, mandate, position_id.to_le_bytes()]`.
///
/// Non-custodial: the account is a risk record only — no funds are held.
#[account]
#[derive(InitSpace)]
pub struct PositionHedge {
    /// Position owner (signer for open; identity check for the crank).
    pub owner: Pubkey,
    /// The global mandate this position was opened under (`has_one`).
    pub mandate: Pubkey,
    /// Monotonic id — also the last PDA seed component.
    pub position_id: u64,
    pub side: Side,
    pub status: PositionStatus,
    /// Margin committed to the position, in quote units (u64).
    pub size: u64,
    /// Entry price, normalised to `PRICE_SCALE`.
    pub entry_price: u64,
    /// Protective stop price, normalised to `PRICE_SCALE`.
    pub stop_loss_price: u64,
    /// Unix timestamp of open.
    pub opened_at_timestamp: i64,
    /// Set when the protective stop executed (fill price = stop).
    pub stopped_at_price: Option<u64>,
    /// Set when the binary hedge executed: margin × max_leverage.
    pub hedge_notional: Option<u64>,
    /// Set when the binary hedge executed: `Yes` or `No`.
    pub hedge_outcome: Option<HedgeOutcome>,
    /// Canonical PDA bump, saved at init.
    pub bump: u8,
}

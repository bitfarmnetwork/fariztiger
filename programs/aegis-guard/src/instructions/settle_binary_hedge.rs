//! `settle_binary_hedge` — deterministic settlement of a binary event hedge
//! against the live Pyth price (v1.0.1).
//!
//! Fail-closed by construction (skill §2.5): settlement refuses — and keeps
//! the stake locked for a later retry — when the price account is stale
//! (older than 3600 s or not Fully verified), when the confidence interval
//! exceeds 100 bps, when the feed does not match the pinned constant, or when
//! the reported price is non-positive. No fallback price, no last-good cache.
//!
//! Economics (single-actor demo semantics, documented in the API contract):
//! the winning side's stake is refunded to the owner; a losing stake is
//! forfeited to the global mandate account (program-owned escrow). Rent always
//! stays with the account until the owner closes it.
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::{
    BINARY_MAX_CONFIDENCE_BPS, BINARY_MAX_PRICE_AGE_SECONDS, BINARY_SEED, MANDATE_SEED,
};
use crate::errors::ErrorCode;
use crate::events::BinaryHedgeSettled;
use crate::oracle;
use crate::state::{BinaryHedge, BinaryStatus, GuardMandate, HedgeOutcome};

#[derive(Accounts)]
#[instruction(binary_id: u64)]
pub struct SettleBinaryHedgeAccountConstraints<'info> {
    /// Hedge owner — settles their own hedge (permissioned for determinism).
    #[account(mut)]
    pub owner: Signer<'info>,

    /// The binary hedge to settle. Stays `Open` when the oracle read refuses
    /// (fail-closed) so settlement can be retried with a fresh price account.
    #[account(
        mut,
        seeds = [
            BINARY_SEED,
            owner.key().as_ref(),
            &binary_id.to_le_bytes()
        ],
        bump = binary.bump,
        has_one = owner @ ErrorCode::Unauthorized
    )]
    pub binary: Account<'info, BinaryHedge>,

    /// Forfeit sink / escrow for a losing stake. Seed-pinned singleton;
    /// `revoked`/`paused` are irrelevant here (escrow custody, not risk).
    #[account(
        mut,
        seeds = [MANDATE_SEED],
        bump = mandate.bump
    )]
    pub mandate: Account<'info, GuardMandate>,

    /// Live Pyth `PriceUpdateV2` — the ONLY settlement input besides the
    /// account's own target/expiry. Read with the binary's hard bounds below.
    pub price_update: Account<'info, PriceUpdateV2>,
}

pub fn handle_settle_binary_hedge(
    context: Context<SettleBinaryHedgeAccountConstraints>,
    binary_id: u64,
) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;

    let binary = &context.accounts.binary;
    require!(binary.status == BinaryStatus::Open, ErrorCode::BinaryAlreadySettled);
    require!(now >= binary.expiry_timestamp, ErrorCode::BinaryNotExpired);
    let _ = binary_id;

    // Fail-closed oracle read with the binary's HARD bounds (no mandate
    // configuration): stale/unverified → 6001, wrong feed → 6004,
    // confidence > 100 bps → 6002, non-positive → 6003. On any refusal the
    // handler returns Err BEFORE any lamport moves — the stake stays locked.
    let oracle_price = oracle::read_price_with_bounds(
        &context.accounts.price_update,
        &binary.pyth_feed_id,
        BINARY_MAX_PRICE_AGE_SECONDS,
        BINARY_MAX_CONFIDENCE_BPS,
        &clock,
    )?;

    let settled_price = oracle_price.price_scaled;
    let target = binary.target_price;
    let won = match binary.side {
        // `Yes` wins when the settle price reaches or exceeds the target.
        HedgeOutcome::Yes => settled_price >= target,
        // `No` wins when the settle price stays below the target.
        HedgeOutcome::No => settled_price < target,
    };

    let stake = binary.collateral_lamports;

    if won {
        // Refund the stake: debit the program-owned PDA, credit the owner.
        let binary_info = context.accounts.binary.to_account_info();
        let owner_info = context.accounts.owner.to_account_info();
        let from = binary_info.lamports();
        require!(from >= stake, ErrorCode::MathOverflow);
        **binary_info.try_borrow_mut_lamports()? = from
            .checked_sub(stake)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
        **owner_info.try_borrow_mut_lamports()? = owner_info
            .lamports()
            .checked_add(stake)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    } else {
        // Forfeit the stake to the mandate escrow (both accounts are owned by
        // this program, so direct lamport movement is legal).
        let binary_info = context.accounts.binary.to_account_info();
        let mandate_info = context.accounts.mandate.to_account_info();
        let from = binary_info.lamports();
        require!(from >= stake, ErrorCode::MathOverflow);
        **binary_info.try_borrow_mut_lamports()? = from
            .checked_sub(stake)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
        **mandate_info.try_borrow_mut_lamports()? = mandate_info
            .lamports()
            .checked_add(stake)
            .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    }

    let binary = &mut context.accounts.binary;
    binary.status = if won {
        BinaryStatus::SettledWon
    } else {
        BinaryStatus::SettledLost
    };
    binary.settled_price = Some(settled_price);
    binary.settled_at_timestamp = Some(now);

    emit!(BinaryHedgeSettled {
        owner: binary.owner,
        binary_id: binary.binary_id,
        side: binary.side,
        won,
        settled_price,
        refunded_lamports: if won { stake } else { 0 },
        forfeited_lamports: if won { 0 } else { stake },
        timestamp: now,
    });
    Ok(())
}

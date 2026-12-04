//! `open_binary_hedge` — open a standalone binary `Yes`/`No` event hedge (v1.0.1).
//!
//! The hedge is linked to the pinned Pyth SOL/USD feed (constant, never an
//! arg), a price target and an expiry timestamp. The owner stakes
//! `collateral_lamports` into the PDA (the only funds the program ever holds
//! for a user). No mandate account: binary hedges are user-scoped, so they
//! stay openable even while the global mandate is paused or revoked — users
//! are never trapped (Tray 2 gap 2 open half; settlement lives in
//! `settle_binary_hedge`).
use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::constants::{BINARY_MAX_TTL_SECONDS, BINARY_MIN_TTL_SECONDS, BINARY_SEED};
use crate::errors::ErrorCode;
use crate::events::BinaryHedgeOpened;
use crate::oracle;
use crate::state::{BinaryHedge, BinaryStatus, HedgeOutcome};

#[derive(Accounts)]
#[instruction(binary_id: u64)]
pub struct OpenBinaryHedgeAccountConstraints<'info> {
    /// Hedge owner. Signs, pays the stake and the rent.
    #[account(mut)]
    pub owner: Signer<'info>,

    /// New binary hedge PDA — unique per (owner, binary_id).
    #[account(
        init,
        payer = owner,
        space = BinaryHedge::DISCRIMINATOR.len() + BinaryHedge::INIT_SPACE,
        seeds = [
            BINARY_SEED,
            owner.key().as_ref(),
            &binary_id.to_le_bytes()
        ],
        bump
    )]
    pub binary: Account<'info, BinaryHedge>,

    pub system_program: Program<'info, System>,
}

pub fn handle_open_binary_hedge(
    context: Context<OpenBinaryHedgeAccountConstraints>,
    binary_id: u64,
    side: HedgeOutcome,
    target_price: u64,
    expiry_timestamp: i64,
    collateral_lamports: u64,
) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;

    require!(collateral_lamports > 0, ErrorCode::ZeroAmount);
    require!(target_price > 0, ErrorCode::InvalidParameter);
    require!(
        expiry_timestamp > now,
        ErrorCode::BinaryExpired
    );
    let ttl = expiry_timestamp
        .checked_sub(now)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    require!(
        (BINARY_MIN_TTL_SECONDS..=BINARY_MAX_TTL_SECONDS).contains(&ttl),
        ErrorCode::InvalidParameter
    );

    // Stake: owner → binary PDA (system transfer INTO the program-owned PDA;
    // the program may later debit its own account directly).
    let cpi = CpiContext::new(
        context.accounts.system_program.key(),
        Transfer {
            from: context.accounts.owner.to_account_info(),
            to: context.accounts.binary.to_account_info(),
        },
    );
    transfer(cpi, collateral_lamports)?;

    // Feed pinned from the program constant — never an instruction arg.
    let pyth_feed_id = oracle::pinned_feed_id()?;

    let binary = &mut context.accounts.binary;
    binary.owner = context.accounts.owner.key();
    binary.binary_id = binary_id;
    binary.side = side;
    binary.pyth_feed_id = pyth_feed_id;
    binary.target_price = target_price;
    binary.expiry_timestamp = expiry_timestamp;
    binary.collateral_lamports = collateral_lamports;
    binary.opened_at_timestamp = now;
    binary.status = BinaryStatus::Open;
    binary.settled_price = None;
    binary.settled_at_timestamp = None;
    binary.bump = context.bumps.binary;

    emit!(BinaryHedgeOpened {
        owner: binary.owner,
        binary_id,
        side,
        target_price,
        expiry_timestamp,
        collateral_lamports,
        timestamp: now,
    });

    Ok(())
}

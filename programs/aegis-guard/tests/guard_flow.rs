//! Happy-path lifecycle: initialize → open → observe → protective stop →
//! auto-hedge → pause → kill switch, with real transactions and exact state
//! assertions after every step.
mod common;

use common::*;
use aegis_guard::state::{HedgeOutcome, PositionStatus, Side};
use solana_keypair::Keypair;

/// Prices at PRICE_SCALE (10^9): 100.0 → 100_000_000_000.
const PRICE_100: u64 = 100_000_000_000;
const PRICE_99: u64 = 99_000_000_000;
const PRICE_95: u64 = 95_000_000_000;
const PRICE_94_5: u64 = 94_500_000_000;
const PRICE_94: u64 = 94_000_000_000;
const PRICE_92: u64 = 92_000_000_000;
const SIZE: u64 = 1_000_000;

fn feed_id() -> [u8; 32] {
    aegis_guard::oracle::pinned_feed_id().expect("pinned feed id parses")
}

/// Unique valid address for a crafted oracle account.
fn fresh_oracle_address() -> solana_address::Address {
    Keypair::new().pubkey()
}

/// Fresh, tight-confidence, fully verified oracle at `price_scaled`
/// (raw Pyth units: price_scaled / 10 because SOL/USD expo = -8 and
/// PRICE_SCALE = 10^9 → raw × 10^1 = price_scaled).
fn fresh_oracle(harness: &mut Harness, oracle_address: solana_address::Address, price_scaled: u64) {
    let now = harness.clock().unix_timestamp;
    let raw_price = (price_scaled / 10) as i64; // expo -8 → ×10 to reach 10^9
    harness.set_oracle_account(
        oracle_address,
        craft_price_update_data(
            [7u8; 32],
            true,
            feed_id(),
            raw_price,
            (raw_price as u64) / 2_000, // 5 bps confidence
            -8,
            now - 2,
        ),
    );
}

fn init_mandate(harness: &mut Harness) {
    let authority = harness.payer.pubkey();
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 2_000, 5, 750);
    assert_success(harness.send(ix));
}

#[test]
fn initialize_creates_the_mandate_singleton() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);

    let mandate = harness.fetch_mandate();
    assert_eq!(
        mandate.authority,
        pubkey_from_address(&harness.payer.pubkey())
    );
    assert!(!mandate.paused);
    assert!(!mandate.revoked);
    assert_eq!(mandate.max_daily_loss_bps, 2_000);
    assert_eq!(mandate.max_leverage, 5);
    assert_eq!(mandate.auto_hedge_threshold_bps, 750);
    assert_eq!(mandate.pyth_feed_id, feed_id());
    assert_eq!(mandate.max_price_age_seconds, 60);
    assert_eq!(mandate.max_confidence_bps, 100);
    assert_eq!(mandate.position_count, 0);
    assert_eq!(mandate.realized_loss_bps_today, 0);
    assert_eq!(mandate.bump, harness.mandate_bump);
}

#[test]
fn open_observe_then_execute_protective_stop() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();

    // Open a long: entry 100.0, stop 95.0.
    let (position, position_bump) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let opened = harness.fetch_position(position);
    assert_eq!(opened.owner, pubkey_from_address(&owner_address));
    assert_eq!(opened.mandate, pubkey_from_address(&harness.mandate));
    assert_eq!(opened.position_id, 0);
    assert_eq!(opened.side, Side::Long);
    assert_eq!(opened.status, PositionStatus::Open);
    assert_eq!(opened.size, SIZE);
    assert_eq!(opened.entry_price, PRICE_100);
    assert_eq!(opened.stop_loss_price, PRICE_95);
    assert_eq!(opened.bump, position_bump);
    assert!(opened.stopped_at_price.is_none());
    assert_eq!(harness.fetch_mandate().position_count, 1);

    // Trigger with a fresh in-bounds price (100.0): observe, no state change.
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_100);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position,
        &oracle_address,
    );
    assert_success(harness.send(ix));
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Open
    );

    // Trigger with price below the stop (94.0 ≤ 95.0): stop executes.
    let stop_oracle = fresh_oracle_address();
    fresh_oracle(&mut harness, stop_oracle, PRICE_94);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position,
        &stop_oracle,
    );
    assert_success(harness.send(ix));

    let stopped = harness.fetch_position(position);
    assert_eq!(stopped.status, PositionStatus::Stopped);
    assert_eq!(stopped.stopped_at_price, Some(PRICE_95));

    // Loss booked: entry 100 → stop 95 = 500 bps against the daily budget.
    let mandate = harness.fetch_mandate();
    assert_eq!(mandate.realized_loss_bps_today, 500);
}

#[test]
fn auto_hedge_fires_at_threshold_with_binary_outcome() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();

    // Long with a wide stop (50.0) so the 750 bps auto-hedge fires first.
    let (position, _) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        SIZE,
        PRICE_100,
        50_000_000_000,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    // Price 92.0 → adverse move 800 bps ≥ 750 → binary `No` hedge.
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_92);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position,
        &oracle_address,
    );
    assert_success(harness.send(ix));

    let hedged = harness.fetch_position(position);
    assert_eq!(hedged.status, PositionStatus::Hedged);
    assert_eq!(hedged.hedge_outcome, Some(HedgeOutcome::No));
    // notional = margin × max_leverage = 1_000_000 × 5.
    assert_eq!(hedged.hedge_notional, Some(5_000_000));
    // A hedge books no loss — only stops do.
    assert_eq!(harness.fetch_mandate().realized_loss_bps_today, 0);
}

#[test]
fn daily_loss_limit_blocks_opens_until_day_roll() {
    let mut harness = Harness::new();
    // 300 bps daily budget — stops below can exhaust it.
    let authority = harness.payer.pubkey();
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 300, 5, 750);
    assert_success(harness.send(ix));

    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();

    // Position 0: entry 100 → stop 99 (100 bps loss when stopped).
    let (position0, _) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position0,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_99,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let stop_oracle = fresh_oracle_address();
    fresh_oracle(&mut harness, stop_oracle, 98_900_000_000);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position0,
        &stop_oracle,
    );
    assert_success(harness.send(ix));
    assert_eq!(harness.fetch_mandate().realized_loss_bps_today, 100);

    // Position 1: entry 100 → stop 97.5 (250 bps loss when stopped).
    let (position1, _) = position_address(&owner_address, 1);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position1,
        Side::Long,
        SIZE,
        PRICE_100,
        97_500_000_000,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let stop_oracle_1 = fresh_oracle_address();
    fresh_oracle(&mut harness, stop_oracle_1, 97_400_000_000);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position1,
        &stop_oracle_1,
    );
    assert_success(harness.send(ix));
    assert_eq!(harness.fetch_mandate().realized_loss_bps_today, 350);

    // Budget exhausted: the next open is refused with the exact code.
    let (position2, _) = position_address(&owner_address, 2);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position2,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::DAILY_LOSS_LIMIT_EXCEEDED,
        "DailyLossLimitExceeded",
    );

    // Day roll resets the budget → open (same id 2, counter unchanged by the
    // refusal) succeeds again.
    let current = harness.clock();
    let rolled = solana_clock::Clock {
        unix_timestamp: current.unix_timestamp + 86_400,
        ..current
    };
    harness.svm.set_sysvar(&rolled);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position2,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));
    let mandate = harness.fetch_mandate();
    assert_eq!(mandate.realized_loss_bps_today, 0);
    assert_eq!(mandate.position_count, 3);
}

#[test]
fn pause_blocks_opens_but_protective_trigger_keeps_running() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();

    // Open one position while running, then pause.
    let (position, _) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let authority = harness.payer.pubkey();
    let ix = ix_set_pause(&authority, &harness.mandate, true);
    assert_success(harness.send(ix));
    assert!(harness.fetch_mandate().paused);

    // Risk-increasing open refused while paused.
    let (position_next, _) = position_address(&owner_address, 1);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position_next,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::PROTOCOL_HALTED,
        "ProtocolHalted",
    );

    // Protective trigger still succeeds while paused — funds never trapped.
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_94);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position,
        &oracle_address,
    );
    assert_success(harness.send(ix));
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Stopped
    );

    // Unpause restores opens.
    let ix = ix_set_pause(&authority, &harness.mandate, false);
    assert_success(harness.send(ix));
    let (position_after, _) = position_address(&owner_address, 1);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position_after,
        Side::Short,
        SIZE,
        PRICE_100,
        105_000_000_000,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));
}

#[test]
fn kill_switch_halts_and_revokes_but_protection_survives() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();

    let (position, _) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    // Pull the kill switch — single transaction.
    let authority = harness.payer.pubkey();
    let ix = ix_kill_switch_revoke(&authority, &harness.mandate);
    assert_success(harness.send(ix));
    let mandate = harness.fetch_mandate();
    assert!(mandate.revoked);
    assert!(mandate.paused);

    // Risk-increasing open refused after revocation.
    let (position_next, _) = position_address(&owner_address, 1);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position_next,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::PROTOCOL_HALTED,
        "ProtocolHalted",
    );

    // Admin instructions refuse after revocation (no un-revoke path).
    let ix = ix_set_pause(&authority, &harness.mandate, false);
    assert_program_error(harness.send(ix), codes::ALREADY_REVOKED, "AlreadyRevoked");
    let ix = ix_update_oracle_bounds(&authority, &harness.mandate, 30, 50);
    assert_program_error(harness.send(ix), codes::ALREADY_REVOKED, "AlreadyRevoked");
    // A second kill-switch pull is refused too.
    let ix = ix_kill_switch_revoke(&authority, &harness.mandate);
    assert_program_error(harness.send(ix), codes::ALREADY_REVOKED, "AlreadyRevoked");

    // Protective trigger STILL runs after the kill switch (truth boundary:
    // revocation must never trap a position without its protective stop).
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_94_5);
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner_address,
        &position,
        &oracle_address,
    );
    assert_success(harness.send(ix));
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Stopped
    );
}

#[test]
fn update_oracle_bounds_clamps_to_hard_limits() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let authority = harness.payer.pubkey();

    // Valid update within clamps.
    let ix = ix_update_oracle_bounds(&authority, &harness.mandate, 30, 50);
    assert_success(harness.send(ix));
    let mandate = harness.fetch_mandate();
    assert_eq!(mandate.max_price_age_seconds, 30);
    assert_eq!(mandate.max_confidence_bps, 50);

    // Below the hard minimum age → refused.
    let ix = ix_update_oracle_bounds(&authority, &harness.mandate, 2, 50);
    assert_program_error(harness.send(ix), codes::INVALID_PARAMETER, "InvalidParameter");

    // Confidence above 100 bps → refused (mission invariant).
    let ix = ix_update_oracle_bounds(&authority, &harness.mandate, 30, 101);
    assert_program_error(harness.send(ix), codes::INVALID_PARAMETER, "InvalidParameter");

    // Restore valid bounds for completeness.
    let ix = ix_update_oracle_bounds(&authority, &harness.mandate, 60, 100);
    assert_success(harness.send(ix));
}

//! v1.0.1 suite: `emergency_close_position` (owner exit, zero oracle
//! dependency) and the binary `Yes`/`No` event hedge (open + deterministic
//! fail-closed settlement). Every test drives real transactions through the
//! compiled program and asserts exact state or exact error codes.
mod common;

use common::*;
use aegis_guard::state::{BinaryStatus, HedgeOutcome, PositionStatus, Side};
use solana_keypair::Keypair;
use solana_signer::Signer as _;

/// Prices at PRICE_SCALE (10^9).
const PRICE_100: u64 = 100_000_000_000;
const PRICE_95: u64 = 95_000_000_000;
const SIZE: u64 = 1_000_000;
const STAKE: u64 = 10_000_000; // 0.01 SOL

fn feed_id() -> [u8; 32] {
    aegis_guard::oracle::pinned_feed_id().expect("pinned feed id parses")
}

fn fresh_oracle_address() -> solana_address::Address {
    Keypair::new().pubkey()
}

/// Fresh, tight-confidence, fully verified oracle at `price_scaled`.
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

/// Open position 0 under the mandate (returns owner keypair + position PDA).
fn open_position0(harness: &mut Harness) -> (Keypair, solana_address::Address) {
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (position0, _) = position_address(&owner_address, 0);
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position0,
        Side::Long,
        SIZE,
        PRICE_100,
        PRICE_95,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));
    (owner, position0)
}

// ---------------------------------------------------------------------------
// emergency_close_position
// ---------------------------------------------------------------------------

#[test]
fn emergency_close_reclaims_lamports_without_any_oracle() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let (owner, position0) = open_position0(&mut harness);
    let owner_address = owner.pubkey();

    let before_owner = harness.svm.get_account(&owner_address).unwrap().lamports;
    let position_lamports = harness.svm.get_account(&position0).unwrap().lamports;
    assert!(position_lamports > 0);

    // No oracle account exists anywhere in this test — the instruction's
    // account list has no PriceUpdateV2 slot, so there is nothing to wait on.
    let ix = ix_emergency_close_position(&owner_address, &harness.mandate, &position0, 0);
    assert_success(harness.send_with_signers(ix, &[&owner]));

    // Account is gone; every lamport landed on the owner.
    assert!(harness.svm.get_account(&position0).is_none());
    let after_owner = harness.svm.get_account(&owner_address).unwrap().lamports;
    // Owner paid the close tx fee, so net gain = position lamports − fee.
    assert!(after_owner + 10_000 >= before_owner + position_lamports);
}

#[test]
fn emergency_close_works_while_paused_and_after_kill_switch() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let (owner, position0) = open_position0(&mut harness);
    let owner_address = owner.pubkey();
    let authority = harness.payer.pubkey();

    // Pause, then the terminal kill switch — both block risk-increasing ops.
    assert_success(harness.send(ix_set_pause(&authority, &harness.mandate, true)));
    assert_success(harness.send(ix_kill_switch_revoke(&authority, &harness.mandate)));
    let mandate = harness.fetch_mandate();
    assert!(mandate.paused && mandate.revoked);

    // The owner's emergency exit still succeeds — no oracle, no mandate gate.
    let ix = ix_emergency_close_position(&owner_address, &harness.mandate, &position0, 0);
    assert_success(harness.send_with_signers(ix, &[&owner]));
    assert!(harness.svm.get_account(&position0).is_none());
}

#[test]
fn emergency_close_by_non_owner_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let (owner, position0) = open_position0(&mut harness);
    let _ = owner;

    let attacker = harness.new_funded_keypair(1_000_000_000);
    let attacker_address = attacker.pubkey();

    // Attacker signs as `owner`: the PDA seeds derive the ATTACKER's position
    // address, which differs from the victim's → seeds constraint refusal.
    let ix = ix_emergency_close_position(&attacker_address, &harness.mandate, &position0, 0);
    assert_program_error(
        harness.send_with_signers(ix, &[&attacker]),
        codes::CONSTRAINT_SEEDS,
        "ConstraintSeeds",
    );
    // Victim's position is untouched.
    let position = harness.fetch_position(position0);
    assert_eq!(position.status, PositionStatus::Open);
}

// ---------------------------------------------------------------------------
// open_binary_hedge + settle_binary_hedge
// ---------------------------------------------------------------------------

#[test]
fn open_binary_hedge_stakes_collateral_and_settles_won() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);

    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (binary, _) = binary_address(&owner_address, 0);
    let now = harness.clock().unix_timestamp;

    let before_owner = harness.svm.get_account(&owner_address).unwrap().lamports;
    let ix = ix_open_binary_hedge(
        &owner_address,
        &binary,
        0,
        HedgeOutcome::Yes,
        PRICE_95,     // target: Yes wins at ≥ 95
        now + 30,     // TTL within [30 s, 30 d]
        STAKE,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let stake_holder = harness.svm.get_account(&binary).unwrap().lamports;
    assert!(stake_holder >= STAKE, "stake moved into the PDA");
    let after_owner = harness.svm.get_account(&owner_address).unwrap().lamports;
    let spent = before_owner - after_owner;
    // Owner paid the stake plus the transaction fee (bounded).
    assert!(
        spent >= STAKE && spent < STAKE + 5_000_000,
        "owner paid stake + fee, got {spent}"
    );

    let hedge = harness.fetch_binary(binary);
    assert_eq!(hedge.owner, owner_address);
    assert_eq!(hedge.side, HedgeOutcome::Yes);
    assert_eq!(hedge.target_price, PRICE_95);
    assert_eq!(hedge.expiry_timestamp, now + 30);
    assert_eq!(hedge.collateral_lamports, STAKE);
    assert_eq!(hedge.status, BinaryStatus::Open);
    assert_eq!(hedge.pyth_feed_id, feed_id());

    // Not expired yet → settlement refused, stake untouched.
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_100);
    let ix = ix_settle_binary_hedge(
        &owner_address,
        &binary,
        &harness.mandate,
        &oracle_address,
        0,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::BINARY_NOT_EXPIRED,
        "BinaryNotExpired",
    );

    // Advance past expiry; price 100 ≥ target 95 → Yes wins → full refund.
    let current = harness.clock();
    harness.svm.set_sysvar(&solana_clock::Clock {
        unix_timestamp: current.unix_timestamp + 31,
        ..current
    });
    fresh_oracle(&mut harness, oracle_address, PRICE_100);
    let before_settle = harness.svm.get_account(&owner_address).unwrap().lamports;
    let ix = ix_settle_binary_hedge(
        &owner_address,
        &binary,
        &harness.mandate,
        &oracle_address,
        0,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let hedge = harness.fetch_binary(binary);
    assert_eq!(hedge.status, BinaryStatus::SettledWon);
    assert_eq!(hedge.settled_price, Some(PRICE_100));
    let after_settle = harness.svm.get_account(&owner_address).unwrap().lamports;
    assert!(after_settle >= before_settle + STAKE, "stake refunded");

    // Second settle → refused.
    let ix = ix_settle_binary_hedge(
        &owner_address,
        &binary,
        &harness.mandate,
        &oracle_address,
        0,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::BINARY_ALREADY_SETTLED,
        "BinaryAlreadySettled",
    );
}

#[test]
fn open_binary_hedge_settles_lost_and_forfeits_to_mandate_escrow() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);

    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (binary, _) = binary_address(&owner_address, 0);
    let now = harness.clock().unix_timestamp;

    let ix = ix_open_binary_hedge(
        &owner_address,
        &binary,
        0,
        HedgeOutcome::Yes,
        PRICE_100, // target: Yes needs ≥ 100
        now + 30,
        STAKE,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let current = harness.clock();
    harness.svm.set_sysvar(&solana_clock::Clock {
        unix_timestamp: current.unix_timestamp + 31,
        ..current
    });
    // Price 95 < target 100 → Yes loses → stake forfeited to the mandate.
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_95);
    let mandate_before = harness.svm.get_account(&harness.mandate).unwrap().lamports;
    let ix = ix_settle_binary_hedge(
        &owner_address,
        &binary,
        &harness.mandate,
        &oracle_address,
        0,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let hedge = harness.fetch_binary(binary);
    assert_eq!(hedge.status, BinaryStatus::SettledLost);
    assert_eq!(hedge.settled_price, Some(PRICE_95));
    let mandate_after = harness.svm.get_account(&harness.mandate).unwrap().lamports;
    assert_eq!(mandate_after, mandate_before + STAKE);
}

#[test]
fn open_binary_hedge_refuses_past_expiry_and_zero_stake() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(1_000_000_000);
    let owner_address = owner.pubkey();
    let (binary, _) = binary_address(&owner_address, 0);
    let now = harness.clock().unix_timestamp;

    // Expiry already in the past.
    let ix = ix_open_binary_hedge(
        &owner_address,
        &binary,
        0,
        HedgeOutcome::No,
        PRICE_95,
        now - 1,
        STAKE,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::BINARY_EXPIRED,
        "BinaryExpired",
    );

    // Zero stake refused (same PDA — the failed open left it uncreated).
    let ix = ix_open_binary_hedge(
        &owner_address,
        &binary,
        0,
        HedgeOutcome::No,
        PRICE_95,
        now + 60,
        0,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::ZERO_AMOUNT,
        "ZeroAmount",
    );
}

#[test]
fn settle_binary_hedge_fails_closed_on_stale_wide_and_mismatched_oracle() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (binary, _) = binary_address(&owner_address, 0);
    let now = harness.clock().unix_timestamp;

    let ix = ix_open_binary_hedge(
        &owner_address,
        &binary,
        0,
        HedgeOutcome::Yes,
        PRICE_95,
        now + 30,
        STAKE,
    );
    assert_success(harness.send_with_signers(ix, &[&owner]));
    let lamports_at_stake = harness.svm.get_account(&binary).unwrap().lamports;

    let current = harness.clock();
    harness.svm.set_sysvar(&solana_clock::Clock {
        unix_timestamp: current.unix_timestamp + 31,
        ..current
    });
    let now = harness.clock().unix_timestamp;

    // 1. Stale price (older than the binary's 3600 s hard bound) → 6001.
    let stale_address = fresh_oracle_address();
    harness.set_oracle_account(
        stale_address,
        craft_price_update_data([7u8; 32], true, feed_id(), 10_000_000_000, 5_000_000, -8, now - 3_700),
    );
    let ix = ix_settle_binary_hedge(&owner_address, &binary, &harness.mandate, &stale_address, 0);
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::STALE_ORACLE_REFUSED,
        "StaleOracleRefused",
    );
    // Fail-closed: stake still locked, status still Open.
    assert_eq!(harness.svm.get_account(&binary).unwrap().lamports, lamports_at_stake);
    assert_eq!(harness.fetch_binary(binary).status, BinaryStatus::Open);

    // 2. Confidence wider than 100 bps → 6002.
    let wide_address = fresh_oracle_address();
    harness.set_oracle_account(
        wide_address,
        craft_price_update_data([7u8; 32], true, feed_id(), 10_000_000_000, 500_000_000, -8, now - 2),
    );
    let ix = ix_settle_binary_hedge(&owner_address, &binary, &harness.mandate, &wide_address, 0);
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::WIDE_CONFIDENCE_REFUSED,
        "WideConfidenceRefused",
    );
    assert_eq!(harness.svm.get_account(&binary).unwrap().lamports, lamports_at_stake);

    // 3. Feed id mismatch → 6004.
    let wrong_feed_address = fresh_oracle_address();
    harness.set_oracle_account(
        wrong_feed_address,
        craft_price_update_data([7u8; 32], true, [9u8; 32], 10_000_000_000, 5_000_000, -8, now - 2),
    );
    let ix = ix_settle_binary_hedge(&owner_address, &binary, &harness.mandate, &wrong_feed_address, 0);
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::ORACLE_FEED_MISMATCH,
        "OracleFeedMismatch",
    );
    assert_eq!(harness.fetch_binary(binary).status, BinaryStatus::Open);

    // Recovery: a fresh valid price settles it (Yes at 100 ≥ 95 → won).
    let good_address = fresh_oracle_address();
    fresh_oracle(&mut harness, good_address, PRICE_100);
    let ix = ix_settle_binary_hedge(&owner_address, &binary, &harness.mandate, &good_address, 0);
    assert_success(harness.send_with_signers(ix, &[&owner]));
    assert_eq!(harness.fetch_binary(binary).status, BinaryStatus::SettledWon);
}

#[test]
fn settle_binary_hedge_by_non_owner_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (binary, _) = binary_address(&owner_address, 0);
    let now = harness.clock().unix_timestamp;
    let ix = ix_open_binary_hedge(&owner_address, &binary, 0, HedgeOutcome::Yes, PRICE_95, now + 30, STAKE);
    assert_success(harness.send_with_signers(ix, &[&owner]));

    let current = harness.clock();
    harness.svm.set_sysvar(&solana_clock::Clock {
        unix_timestamp: current.unix_timestamp + 31,
        ..current
    });
    let oracle_address = fresh_oracle_address();
    fresh_oracle(&mut harness, oracle_address, PRICE_100);

    let attacker = harness.new_funded_keypair(1_000_000_000);
    let attacker_address = attacker.pubkey();
    let ix = ix_settle_binary_hedge(&attacker_address, &binary, &harness.mandate, &oracle_address, 0);
    assert_program_error(
        harness.send_with_signers(ix, &[&attacker]),
        codes::CONSTRAINT_SEEDS,
        "ConstraintSeeds",
    );
    assert_eq!(harness.fetch_binary(binary).status, BinaryStatus::Open);
}

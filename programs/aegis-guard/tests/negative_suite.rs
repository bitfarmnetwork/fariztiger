//! Mandatory negative / adversarial suite (skill §6). Every test asserts the
//! SPECIFIC error code — never just "it threw".
mod common;

use common::*;
use aegis_guard::state::{PositionStatus, Side};
use solana_account::Account;
use solana_address::Address;
use solana_instruction::error::InstructionError;
use solana_keypair::Keypair;
use solana_transaction_error::TransactionError;

const PRICE_100: u64 = 100_000_000_000;
const SIZE: u64 = 1_000_000;

fn feed_id() -> [u8; 32] {
    aegis_guard::oracle::pinned_feed_id().expect("pinned feed id parses")
}

fn fresh_address() -> Address {
    Keypair::new().pubkey()
}

fn init_mandate(harness: &mut Harness) {
    let authority = harness.payer.pubkey();
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 2_000, 5, 750);
    assert_success(harness.send(ix));
}

/// Open position 0 for `owner`: long, entry 100.0, stop 50.0 (wide, so stops
/// and hedges never collide with the assertions in these tests).
fn open_wide_stop_long(harness: &mut Harness, owner: &Keypair) -> Address {
    let owner_address = owner.pubkey();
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
    assert_success(harness.send_with_signers(ix, &[owner]));
    position
}

fn trigger(
    harness: &mut Harness,
    owner: &Keypair,
    position: Address,
    oracle: Address,
) -> litesvm::types::TransactionResult {
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &owner.pubkey(),
        &position,
        &oracle,
    );
    harness.send(ix)
}

// ---------------------------------------------------------------------------
// Oracle fail-closed suite (items 1–4 of the mandatory list).
// ---------------------------------------------------------------------------

#[test]
fn stale_pyth_price_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    // Publish time 1 hour old vs max_price_age 60s.
    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    let raw_price: i64 = 10_000_000_000; // 100.0 at expo -8 → 10^9 scale
    harness.set_oracle_account(
        oracle,
        craft_price_update_data([7u8; 32], true, feed_id(), raw_price, 5_000_000, -8, now - 3_600),
    );

    let failure = assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::STALE_ORACLE_REFUSED,
        "StaleOracleRefused",
    );
    assert!(
        failure.meta.logs.join("\n").contains("Program log"),
        "stale refusal must be a program-level error"
    );
    // Position untouched by the refusal.
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Open
    );
}

#[test]
fn wide_confidence_interval_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    // conf = price / 50 → 200 bps > 100 bps mandate bound.
    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    let raw_price: i64 = 10_000_000_000;
    harness.set_oracle_account(
        oracle,
        craft_price_update_data(
            [7u8; 32],
            true,
            feed_id(),
            raw_price,
            (raw_price as u64) / 50,
            -8,
            now - 2,
        ),
    );

    assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::WIDE_CONFIDENCE_REFUSED,
        "WideConfidenceRefused",
    );
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Open
    );
}

#[test]
fn mismatched_feed_id_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    harness.set_oracle_account(
        oracle,
        craft_price_update_data(
            [7u8; 32],
            true,
            [9u8; 32], // not the pinned SOL/USD feed
            10_000_000_000,
            5_000_000,
            -8,
            now - 2,
        ),
    );

    assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::ORACLE_FEED_MISMATCH,
        "OracleFeedMismatch",
    );
}

#[test]
fn partially_verified_update_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    harness.set_oracle_account(
        oracle,
        craft_price_update_data(
            [7u8; 32],
            false, // Partial verification — not Full
            feed_id(),
            10_000_000_000,
            5_000_000,
            -8,
            now - 2,
        ),
    );

    assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::STALE_ORACLE_REFUSED,
        "StaleOracleRefused",
    );
}

#[test]
fn non_positive_price_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    harness.set_oracle_account(
        oracle,
        craft_price_update_data([7u8; 32], true, feed_id(), 0, 0, -8, now - 2),
    );

    assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::INVALID_ORACLE_PRICE,
        "InvalidOraclePrice",
    );
}

#[test]
fn oracle_account_not_owned_by_receiver_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    // Crafted bytes, but owned by the system program → Anchor owner
    // constraint rejects before any price logic runs.
    let now = harness.clock().unix_timestamp;
    let oracle = fresh_address();
    let data = craft_price_update_data([7u8; 32], true, feed_id(), 10_000_000_000, 5_000_000, -8, now - 2);
    let lamports = harness.svm.minimum_balance_for_rent_exemption(data.len());
    harness
        .svm
        .set_account(
            oracle,
            Account {
                lamports,
                data,
                owner: solana_address::address!("11111111111111111111111111111111"),
                executable: false,
                rent_epoch: 0,
            },
        )
        .expect("account installed");

    // Anchor's `Account::try_from` owner check fires before the
    // `#[account(owner = ...)]` constraint: AccountOwnedByWrongProgram.
    assert_program_error(
        trigger(&mut harness, &owner, position, oracle),
        codes::ACCOUNT_OWNED_BY_WRONG_PROGRAM,
        "AccountOwnedByWrongProgram",
    );
}

// ---------------------------------------------------------------------------
// Math / parameters (items 5, 11).
// ---------------------------------------------------------------------------

#[test]
fn overflowing_size_is_refused_without_panic() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (position, _) = position_address(&owner_address, 0);

    // u64::MAX margin × 5x leverage overflows u64 → MathOverflow, no panic.
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        u64::MAX,
        PRICE_100,
        50_000_000_000,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::MATH_OVERFLOW,
        "MathOverflow",
    );
}

#[test]
fn zero_size_is_refused() {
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
        0,
        PRICE_100,
        50_000_000_000,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::ZERO_AMOUNT,
        "ZeroAmount",
    );
}

#[test]
fn stop_loss_on_wrong_side_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let owner_address = owner.pubkey();
    let (position, _) = position_address(&owner_address, 0);

    // Long with stop ABOVE entry → InvalidStopLoss.
    let ix = ix_open_guarded_position(
        &owner_address,
        &harness.mandate,
        &position,
        Side::Long,
        SIZE,
        PRICE_100,
        105_000_000_000,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::INVALID_STOP_LOSS,
        "InvalidStopLoss",
    );
}

#[test]
fn out_of_range_init_parameters_are_refused() {
    let mut harness = Harness::new();
    let authority = harness.payer.pubkey();

    // Leverage 0 → InvalidParameter.
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 2_000, 0, 750);
    assert_program_error(harness.send(ix), codes::INVALID_PARAMETER, "InvalidParameter");

    // Leverage 101 > MAX_LEVERAGE_CAP → InvalidParameter.
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 2_000, 101, 750);
    assert_program_error(harness.send(ix), codes::INVALID_PARAMETER, "InvalidParameter");

    // Zero daily-loss budget → InvalidParameter.
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 0, 5, 750);
    assert_program_error(harness.send(ix), codes::INVALID_PARAMETER, "InvalidParameter");
}

// ---------------------------------------------------------------------------
// Authority / PDA isolation (items 6, 7).
// ---------------------------------------------------------------------------

#[test]
fn reinitializing_an_existing_mandate_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);

    // Second init hits the system `allocate` guard: the account already has
    // data → SystemError::AccountAlreadyInUse (custom program error 0).
    let authority = harness.payer.pubkey();
    let ix = ix_initialize_mandate(&authority, &harness.mandate, 1_000, 3, 500);
    let failure = match harness.send(ix) {
        Ok(metadata) => panic!(
            "re-init must fail; state: {:?}",
            metadata.logs.join("\n")
        ),
        Err(failure) => failure,
    };
    match &failure.err {
        TransactionError::InstructionError(_, InstructionError::Custom(0)) => {}
        other => panic!("expected Custom(0) AccountAlreadyInUse, got {other:?}"),
    }
    let logs = failure.meta.logs.join("\n");
    assert!(
        logs.contains("already in use"),
        "expected system allocate refusal, logs:\n{logs}"
    );
    // Original mandate state survived untouched.
    let mandate = harness.fetch_mandate();
    assert_eq!(mandate.max_daily_loss_bps, 2_000);
    assert_eq!(mandate.max_leverage, 5);
}

#[test]
fn kill_switch_with_wrong_authority_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);

    let impostor = harness.new_funded_keypair(1_000_000_000);
    let ix = ix_kill_switch_revoke(&impostor.pubkey(), &harness.mandate);
    let result = harness.send_with_signers(ix, &[&impostor]);

    // has_one = authority fails: the impostor signed but is not the mandate
    // authority.
    assert_program_error(result, codes::CONSTRAINT_HAS_ONE, "ConstraintHasOne");
    assert!(!harness.fetch_mandate().revoked);
}

#[test]
fn trigger_with_wrong_position_owner_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    // Fresh in-bounds oracle so only the PDA seed check can fail.
    let oracle = fresh_address();
    let now = harness.clock().unix_timestamp;
    harness.set_oracle_account(
        oracle,
        craft_price_update_data([7u8; 32], true, feed_id(), 10_000_000_000, 5_000_000, -8, now - 2),
    );

    let wrong_owner = fresh_address();
    let ix = ix_trigger_ember_guard_or_hedge(
        &harness.payer.pubkey(),
        &harness.mandate,
        &wrong_owner,
        &position,
        &oracle,
    );
    assert_program_error(harness.send(ix), codes::CONSTRAINT_SEEDS, "ConstraintSeeds");
}

// ---------------------------------------------------------------------------
// Halted protocol + closed-position guard (items 9, plus exact-code coverage).
// ---------------------------------------------------------------------------

#[test]
fn open_while_paused_is_refused_with_protocol_halted() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let authority = harness.payer.pubkey();
    let ix = ix_set_pause(&authority, &harness.mandate, true);
    assert_success(harness.send(ix));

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
        50_000_000_000,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::PROTOCOL_HALTED,
        "ProtocolHalted",
    );
}

#[test]
fn open_after_kill_switch_is_refused_with_protocol_halted() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let authority = harness.payer.pubkey();
    let ix = ix_kill_switch_revoke(&authority, &harness.mandate);
    assert_success(harness.send(ix));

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
        50_000_000_000,
    );
    assert_program_error(
        harness.send_with_signers(ix, &[&owner]),
        codes::PROTOCOL_HALTED,
        "ProtocolHalted",
    );
}

#[test]
fn trigger_on_stopped_position_is_refused() {
    let mut harness = Harness::new();
    init_mandate(&mut harness);
    let owner = harness.new_funded_keypair(2_000_000_000);
    let position = open_wide_stop_long(&mut harness, &owner);

    // Stop it first.
    let stop_oracle = fresh_address();
    let now = harness.clock().unix_timestamp;
    harness.set_oracle_account(
        stop_oracle,
        craft_price_update_data([7u8; 32], true, feed_id(), 4_000_000_000, 2_000_000, -8, now - 2),
    );
    assert_success(trigger(&mut harness, &owner, position, stop_oracle));
    assert_eq!(
        harness.fetch_position(position).status,
        PositionStatus::Stopped
    );

    // Second trigger → PositionNotActive (exact code).
    let second_oracle = fresh_address();
    let now = harness.clock().unix_timestamp;
    harness.set_oracle_account(
        second_oracle,
        craft_price_update_data([7u8; 32], true, feed_id(), 4_000_000_000, 2_000_000, -8, now - 2),
    );
    assert_program_error(
        trigger(&mut harness, &owner, position, second_oracle),
        codes::POSITION_NOT_ACTIVE,
        "PositionNotActive",
    );
}

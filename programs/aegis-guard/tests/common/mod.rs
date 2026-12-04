//! Shared LiteSVM harness for the aegis-guard test suite.
//!
//! Every test sends real transactions through the compiled program (loaded
//! from `target/deploy/aegis_guard.so`) and asserts state changes or exact
//! error codes — no mocked program behavior.
#![allow(dead_code)]

use std::path::PathBuf;

use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::AccountDeserialize;
use anchor_lang::InstructionData;
use aegis_guard::constants::{BINARY_SEED, MANDATE_SEED, POSITION_SEED};
use aegis_guard::instruction;
use aegis_guard::state::{BinaryHedge, GuardMandate, HedgeOutcome, PositionHedge};
use aegis_guard::ID;
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata, TransactionResult};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::{Address, address};
use solana_clock::Clock;
use solana_instruction::error::InstructionError;
use solana_keypair::Keypair;
use solana_message::Message;
// Re-exported so every test crate picks the trait up through `use common::*`
// (call sites use `Keypair::pubkey()` from `Signer`).
pub use solana_signer::Signer;
use solana_transaction::Transaction;
use solana_transaction_error::TransactionError;

/// Program id from `declare_id!` — must match `target/deploy` keypair.
pub const PROGRAM_ADDRESS: Address = address!("HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E");

/// Pyth receiver program owner of `PriceUpdateV2` accounts
/// (`pyth-solana-receiver-sdk` 2.0.0 default `declare_id!`).
pub const PYTH_RECEIVER_ADDRESS: Address =
    address!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

/// Program error numbers — must match `errors.rs` declaration order (+6000).
pub mod codes {
    pub const MATH_OVERFLOW: u32 = 6000;
    pub const STALE_ORACLE_REFUSED: u32 = 6001;
    pub const WIDE_CONFIDENCE_REFUSED: u32 = 6002;
    pub const INVALID_ORACLE_PRICE: u32 = 6003;
    pub const ORACLE_FEED_MISMATCH: u32 = 6004;
    pub const PROTOCOL_HALTED: u32 = 6005;
    pub const ZERO_AMOUNT: u32 = 6006;
    pub const INVALID_STOP_LOSS: u32 = 6007;
    pub const INVALID_PARAMETER: u32 = 6008;
    pub const DAILY_LOSS_LIMIT_EXCEEDED: u32 = 6009;
    pub const POSITION_NOT_ACTIVE: u32 = 6010;
    pub const ALREADY_REVOKED: u32 = 6012;
    pub const UNAUTHORIZED: u32 = 6013;
    pub const BINARY_NOT_EXPIRED: u32 = 6014;
    pub const BINARY_ALREADY_SETTLED: u32 = 6015;
    pub const BINARY_EXPIRED: u32 = 6016;
    // Anchor framework constraint errors.
    pub const CONSTRAINT_HAS_ONE: u32 = 2001;
    pub const CONSTRAINT_SIGNER: u32 = 2002;
    pub const CONSTRAINT_OWNER: u32 = 2004;
    pub const CONSTRAINT_SEEDS: u32 = 2006;
    // Anchor framework account errors (Account::try_from fires before
    // the #[account(owner = ...)] constraint).
    pub const ACCOUNT_OWNED_BY_WRONG_PROGRAM: u32 = 3007;
}

/// Test harness around LiteSVM with a funded payer.
pub struct Harness {
    pub svm: LiteSVM,
    pub payer: Keypair,
    pub mandate: Address,
    pub mandate_bump: u8,
}

impl Harness {
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        let program_so = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target/deploy/aegis_guard.so");
        let program_so = std::env::var("AEGIS_PROGRAM_SO")
            .map(PathBuf::from)
            .unwrap_or(program_so);
        assert!(
            program_so.exists(),
            "compiled program missing at {} — run `NO_DNA=1 anchor build` first",
            program_so.display()
        );
        svm.add_program_from_file(PROGRAM_ADDRESS, &program_so)
            .expect("program loads into LiteSVM");

        let payer = Keypair::new();
        svm.airdrop(&payer.pubkey(), 10_000_000_000)
            .expect("payer airdrop");

        let (mandate, mandate_bump) =
            anchor_lang::solana_program::pubkey::Pubkey::find_program_address(
                &[MANDATE_SEED],
                &ID,
            );
        Self {
            svm,
            payer,
            mandate: address_from_pubkey(&mandate),
            mandate_bump,
        }
    }

    pub fn new_funded_keypair(&mut self, lamports: u64) -> Keypair {
        let keypair = Keypair::new();
        self.svm.airdrop(&keypair.pubkey(), lamports).expect("airdrop");
        keypair
    }

    pub fn latest_blockhash(&self) -> solana_hash::Hash {
        self.svm.latest_blockhash()
    }

    pub fn clock(&self) -> Clock {
        self.svm.get_sysvar::<Clock>()
    }

    /// Send one instruction with the harness payer as fee payer.
    pub fn send(&mut self, ix: Instruction) -> TransactionResult {
        // Identical ix bytes + unchanged blockhash => identical signature
        // => LiteSVM rejects as AlreadyProcessed. Expire first.
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let payer_address = self.payer.pubkey();
        let message = Message::new_with_blockhash(&[ix], Some(&payer_address), &blockhash);
        let transaction = Transaction::new(&[&self.payer], message, blockhash);
        self.svm.send_transaction(transaction)
    }

    /// Send one instruction signed by `extra_signers` as well as the payer.
    pub fn send_with_signers(
        &mut self,
        ix: Instruction,
        extra_signers: &[&Keypair],
    ) -> TransactionResult {
        // Identical ix bytes + unchanged blockhash => identical signature
        // => LiteSVM rejects as AlreadyProcessed. Expire first.
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let payer_address = self.payer.pubkey();
        let message = Message::new_with_blockhash(&[ix], Some(&payer_address), &blockhash);
        let mut signers: Vec<&Keypair> = vec![&self.payer];
        signers.extend_from_slice(extra_signers);
        let transaction = Transaction::new(&signers, message, blockhash);
        self.svm.send_transaction(transaction)
    }

    pub fn fetch_mandate(&self) -> GuardMandate {
        let account = self
            .svm
            .get_account(&self.mandate)
            .expect("mandate account exists");
        deserialize_anchor::<GuardMandate>(&account.data)
    }

    pub fn fetch_position(&self, address: Address) -> PositionHedge {
        let account = self
            .svm
            .get_account(&address)
            .expect("position account exists");
        deserialize_anchor::<PositionHedge>(&account.data)
    }

    pub fn fetch_binary(&self, address: Address) -> BinaryHedge {
        let account = self
            .svm
            .get_account(&address)
            .expect("binary account exists");
        deserialize_anchor::<BinaryHedge>(&account.data)
    }

    /// Install a crafted `PriceUpdateV2` account owned by the Pyth receiver.
    pub fn set_oracle_account(&mut self, address: Address, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        let account = Account {
            lamports,
            data,
            owner: PYTH_RECEIVER_ADDRESS,
            executable: false,
            rent_epoch: 0,
        };
        self.svm
            .set_account(address, account)
            .expect("oracle account installed");
    }
}

pub fn deserialize_anchor<T: AccountDeserialize>(data: &[u8]) -> T {
    let mut cursor: &[u8] = data;
    T::try_deserialize(&mut cursor).expect("account deserializes with anchor discriminator")
}

pub fn address_from_pubkey(pubkey: &anchor_lang::solana_program::pubkey::Pubkey) -> Address {
    Address::new_from_array(pubkey.to_bytes())
}

pub fn pubkey_from_address(address: &Address) -> anchor_lang::solana_program::pubkey::Pubkey {
    anchor_lang::solana_program::pubkey::Pubkey::new_from_array(address.to_bytes())
}

/// Position PDA for `owner` + `position_id` under the singleton mandate.
pub fn position_address(owner: &Address, position_id: u64) -> (Address, u8) {
    let owner_key = pubkey_from_address(owner);
    let (mandate_key, _) =
        anchor_lang::solana_program::pubkey::Pubkey::find_program_address(&[MANDATE_SEED], &ID);
    let (position, bump) = anchor_lang::solana_program::pubkey::Pubkey::find_program_address(
        &[
            POSITION_SEED,
            owner_key.as_ref(),
            mandate_key.as_ref(),
            &position_id.to_le_bytes(),
        ],
        &ID,
    );
    (address_from_pubkey(&position), bump)
}

/// Binary hedge PDA for `owner` + `binary_id`.
pub fn binary_address(owner: &Address, binary_id: u64) -> (Address, u8) {
    let owner_key = pubkey_from_address(owner);
    let (binary, bump) = anchor_lang::solana_program::pubkey::Pubkey::find_program_address(
        &[
            BINARY_SEED,
            owner_key.as_ref(),
            &binary_id.to_le_bytes(),
        ],
        &ID,
    );
    (address_from_pubkey(&binary), bump)
}

// ---------------------------------------------------------------------------
// Instruction builders (data from `crate::instruction`, metas by hand).
// ---------------------------------------------------------------------------

pub fn ix_initialize_mandate(
    authority: &Address,
    mandate: &Address,
    max_daily_loss_bps: u16,
    max_leverage: u8,
    auto_hedge_threshold_bps: u16,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(authority), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
            AccountMeta::new_readonly(
                anchor_lang::system_program::ID,
                false,
            ),
        ],
        data: instruction::InitializeMandate {
            max_daily_loss_bps,
            max_leverage,
            auto_hedge_threshold_bps,
        }
        .data(),
    }
}

pub fn ix_open_guarded_position(
    owner: &Address,
    mandate: &Address,
    position: &Address,
    side: aegis_guard::state::Side,
    size: u64,
    entry_price: u64,
    stop_loss_price: u64,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(owner), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
            AccountMeta::new(pubkey_from_address(position), false),
            AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
        ],
        data: instruction::OpenGuardedPosition {
            side,
            size,
            entry_price,
            stop_loss_price,
        }
        .data(),
    }
}

pub fn ix_trigger_ember_guard_or_hedge(
    crank: &Address,
    mandate: &Address,
    position_owner: &Address,
    position: &Address,
    price_update: &Address,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new_readonly(pubkey_from_address(crank), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
            AccountMeta::new_readonly(pubkey_from_address(position_owner), false),
            AccountMeta::new(pubkey_from_address(position), false),
            AccountMeta::new_readonly(pubkey_from_address(price_update), false),
        ],
        data: instruction::TriggerEmberGuardOrHedge {}.data(),
    }
}

pub fn ix_kill_switch_revoke(authority: &Address, mandate: &Address) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(authority), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
        ],
        data: instruction::KillSwitchRevoke {}.data(),
    }
}

pub fn ix_set_pause(authority: &Address, mandate: &Address, paused: bool) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new_readonly(pubkey_from_address(authority), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
        ],
        data: instruction::SetPause { paused }.data(),
    }
}

pub fn ix_update_oracle_bounds(
    authority: &Address,
    mandate: &Address,
    max_price_age_seconds: u64,
    max_confidence_bps: u16,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new_readonly(pubkey_from_address(authority), true),
            AccountMeta::new(pubkey_from_address(mandate), false),
        ],
        data: instruction::UpdateOracleBounds {
            max_price_age_seconds,
            max_confidence_bps,
        }
        .data(),
    }
}

pub fn ix_emergency_close_position(
    owner: &Address,
    mandate: &Address,
    position: &Address,
    position_id: u64,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(owner), true),
            AccountMeta::new_readonly(pubkey_from_address(mandate), false),
            AccountMeta::new(pubkey_from_address(position), false),
        ],
        data: instruction::EmergencyClosePosition { position_id }.data(),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_open_binary_hedge(
    owner: &Address,
    binary: &Address,
    binary_id: u64,
    side: HedgeOutcome,
    target_price: u64,
    expiry_timestamp: i64,
    collateral_lamports: u64,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(owner), true),
            AccountMeta::new(pubkey_from_address(binary), false),
            AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
        ],
        data: instruction::OpenBinaryHedge {
            binary_id,
            side,
            target_price,
            expiry_timestamp,
            collateral_lamports,
        }
        .data(),
    }
}

pub fn ix_settle_binary_hedge(
    owner: &Address,
    binary: &Address,
    mandate: &Address,
    price_update: &Address,
    binary_id: u64,
) -> Instruction {
    Instruction {
        program_id: pubkey_from_address(&PROGRAM_ADDRESS),
        accounts: vec![
            AccountMeta::new(pubkey_from_address(owner), true),
            AccountMeta::new(pubkey_from_address(binary), false),
            AccountMeta::new(pubkey_from_address(mandate), false),
            AccountMeta::new_readonly(pubkey_from_address(price_update), false),
        ],
        data: instruction::SettleBinaryHedge { binary_id }.data(),
    }
}

// ---------------------------------------------------------------------------
// Crafted `PriceUpdateV2` account data (Borsh layout from
// `pyth-solana-receiver-sdk` 2.0.0 — real accounts carry the same bytes,
// only posted through the receiver program).
// ---------------------------------------------------------------------------

/// discriminator(8) + write_authority(32) + verification_level(1 = Full)
/// + PriceFeedMessage(84) + posted_slot(8)
pub fn craft_price_update_data(
    write_authority: [u8; 32],
    full_verification: bool,
    feed_id: [u8; 32],
    price: i64,
    conf: u64,
    exponent: i32,
    publish_time: i64,
) -> Vec<u8> {
    use anchor_lang::Discriminator;
    use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;
    let mut data = Vec::with_capacity(140);
    data.extend_from_slice(&PriceUpdateV2::DISCRIMINATOR);
    data.extend_from_slice(&write_authority);
    if full_verification {
        data.push(1); // VerificationLevel::Full
    } else {
        data.push(0); // VerificationLevel::Partial
        data.push(5); // num_signatures — still below Full
    }
    data.extend_from_slice(&feed_id);
    data.extend_from_slice(&price.to_le_bytes());
    data.extend_from_slice(&conf.to_le_bytes());
    data.extend_from_slice(&exponent.to_le_bytes());
    data.extend_from_slice(&publish_time.to_le_bytes());
    data.extend_from_slice(&publish_time.to_le_bytes()); // prev_publish_time
    data.extend_from_slice(&price.to_le_bytes()); // ema_price
    data.extend_from_slice(&conf.to_le_bytes()); // ema_conf
    data.extend_from_slice(&0u64.to_le_bytes()); // posted_slot
    data
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

/// Assert the transaction failed with exactly `expected_code` and that the
/// logs name the anchor error `expected_name`.
pub fn assert_program_error(
    result: TransactionResult,
    expected_code: u32,
    expected_name: &str,
) -> FailedTransactionMetadata {
    let failure = match result {
        Ok(metadata) => panic!(
            "expected error {expected_name} ({expected_code}), transaction succeeded; logs:\n{}",
            metadata.logs.join("\n")
        ),
        Err(failure) => failure,
    };
    match &failure.err {
        TransactionError::InstructionError(_, InstructionError::Custom(code)) => {
            assert_eq!(
                *code, expected_code,
                "expected {expected_name} ({expected_code}), got {code}; logs:\n{}",
                failure.meta.logs.join("\n")
            );
        }
        other => panic!(
            "expected InstructionError::Custom({expected_code}) for {expected_name}, got {other:?}; logs:\n{}",
            failure.meta.logs.join("\n")
        ),
    }
    let logs = failure.meta.logs.join("\n");
    assert!(
        logs.contains(&format!("Error Code: {expected_name}")),
        "logs missing `Error Code: {expected_name}`:\n{logs}"
    );
    failure
}

/// Assert the transaction succeeded and return its metadata (for log checks).
pub fn assert_success(result: TransactionResult) -> TransactionMetadata {
    match result {
        Ok(metadata) => metadata,
        Err(failure) => panic!(
            "expected success, got {:?}; logs:\n{}",
            failure.err,
            failure.meta.logs.join("\n")
        ),
    }
}

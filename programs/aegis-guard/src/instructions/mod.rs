//! Instruction handlers + account structs. The `pub use` globs are required:
//! `#[program]` re-exports `__client_accounts_*` from the crate root through
//! this chain (official Anchor template layout).
pub mod emergency_close_position;
pub mod initialize_mandate;
pub mod kill_switch_revoke;
pub mod open_binary_hedge;
pub mod open_guarded_position;
pub mod set_pause;
pub mod settle_binary_hedge;
pub mod trigger_ember_guard_or_hedge;
pub mod update_oracle_bounds;

pub use emergency_close_position::*;
pub use initialize_mandate::*;
pub use kill_switch_revoke::*;
pub use open_binary_hedge::*;
pub use open_guarded_position::*;
pub use set_pause::*;
pub use settle_binary_hedge::*;
pub use trigger_ember_guard_or_hedge::*;
pub use update_oracle_bounds::*;

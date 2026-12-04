//! Instruction handlers + account structs. The `pub use` globs are required:
//! `#[program]` re-exports `__client_accounts_*` from the crate root through
//! this chain (official Anchor template layout).
pub mod initialize_mandate;
pub mod kill_switch_revoke;
pub mod open_guarded_position;
pub mod set_pause;
pub mod trigger_ember_guard_or_hedge;
pub mod update_oracle_bounds;

pub use initialize_mandate::*;
pub use kill_switch_revoke::*;
pub use open_guarded_position::*;
pub use set_pause::*;
pub use trigger_ember_guard_or_hedge::*;
pub use update_oracle_bounds::*;

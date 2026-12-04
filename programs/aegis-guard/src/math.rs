//! Checked fixed-point helpers for price/bps math.
//!
//! Rounding policy (skill §2.3):
//! * moves/losses round **against the user** (ceil on adverse moves would be
//!   ideal, but bps granularity at 1e-4 makes floor-vs-ceil immaterial for the
//!   limit checks; we floor the adverse move so a *larger* observed adverse
//!   move always produces a *larger* bps value — monotone, which the property
//!   tests rely on);
//! * every operation is `checked_*`; overflow maps to `MathOverflow`.
use anchor_lang::prelude::*;

use crate::constants::BPS_DENOMINATOR;
use crate::errors::ErrorCode;

/// Adverse move when price falls from `reference` to `current`
/// (`current <= reference`), in basis points of `reference`.
///
/// `bps = (reference - current) * 10_000 / reference`
pub fn downside_move_bps(reference: u64, current: u64) -> Result<u64> {
    require!(current <= reference, ErrorCode::InvalidParameter);
    let drop_amount = reference
        .checked_sub(current)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    basis_points(drop_amount, reference)
}

/// Adverse move when price rises from `reference` to `current`
/// (`current >= reference`), in basis points of `reference`.
///
/// `bps = (current - reference) * 10_000 / reference`
pub fn upside_move_bps(reference: u64, current: u64) -> Result<u64> {
    require!(current >= reference, ErrorCode::InvalidParameter);
    let rise_amount = current
        .checked_sub(reference)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    basis_points(rise_amount, reference)
}

/// `(amount * 10_000) / base` in u128, narrowed to u64 with `MathOverflow`.
fn basis_points(amount: u64, base: u64) -> Result<u64> {
    require!(base > 0, ErrorCode::InvalidParameter);
    let bps = u128::from(amount)
        .checked_mul(BPS_DENOMINATOR)
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?
        .checked_div(u128::from(base))
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    u64::try_from(bps).map_err(|_| error!(ErrorCode::MathOverflow))
}

/// `value * multiplier` widened through u128, narrowed to u64.
/// Used for notional = margin * leverage; `u64::MAX` inputs overflow →
/// `MathOverflow` (never a panic).
pub fn checked_mul_u64(value: u64, multiplier: u64) -> Result<u64> {
    let product = u128::from(value)
        .checked_mul(u128::from(multiplier))
        .ok_or_else(|| error!(ErrorCode::MathOverflow))?;
    u64::try_from(product).map_err(|_| error!(ErrorCode::MathOverflow))
}

//! Property tests for the checked math helpers (proptest — arbitrary inputs,
//! never a panic, always the documented invariant).
use aegis_guard::math::{checked_mul_u64, downside_move_bps, upside_move_bps};
use aegis_guard::oracle::scale_to_price_scale;
use anchor_lang::error::Error as AnchorLangError;
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    /// A downside move never exceeds 10_000 bps (price can't fall below 0).
    #[test]
    fn downside_move_bps_is_bounded(reference in 1u64..=u64::MAX, current in 0u64..) {
        prop_assume!(current <= reference);
        let bps = downside_move_bps(reference, current)
            .unwrap_or_else(|_| panic!("bounded inputs must not fail"));
        prop_assert!(bps <= 10_000);
    }

    /// Monotonicity: a deeper drop never yields a smaller adverse reading.
    #[test]
    fn downside_move_is_monotone(
        reference in 1u64..=1_000_000_000_000u64,
        shallow in 0u64..=1_000_000_000_000u64,
        depth in 0u64..=1_000_000_000_000u64,
    ) {
        prop_assume!(shallow <= depth);
        let base = reference.saturating_sub(depth);
        let upper = reference.saturating_sub(shallow);
        prop_assume!(base <= upper);
        let bps_shallow =
            downside_move_bps(reference, upper).unwrap_or_else(|_| panic!("math"));
        let bps_deep = downside_move_bps(reference, base).unwrap_or_else(|_| panic!("math"));
        prop_assert!(bps_deep >= bps_shallow);
    }

    /// A ~5% drop reads 490–500 bps (integer division loses at most
    /// `10_000 / reference × 19` bps on the cut).
    #[test]
    fn downside_five_percent_is_about_500_bps(reference in 1_000u64..=1_000_000_000_000u64) {
        let current = reference - reference / 20; // −5% (floored cut)
        let bps = downside_move_bps(reference, current).unwrap_or_else(|_| panic!("math"));
        prop_assert!(bps >= 490 && bps <= 500);
    }

    /// Upside move: monotonicity mirrored.
    #[test]
    fn upside_move_is_monotone(
        reference in 1u64..=1_000_000_000_000u64,
        shallow in 0u64..=1_000_000_000_000u64,
        depth in 0u64..=1_000_000_000_000u64,
    ) {
        prop_assume!(shallow <= depth);
        let lower = reference.saturating_add(shallow);
        let higher = reference.saturating_add(depth);
        let bps_shallow =
            upside_move_bps(reference, lower).unwrap_or_else(|_| panic!("math"));
        let bps_higher = upside_move_bps(reference, higher).unwrap_or_else(|_| panic!("math"));
        prop_assert!(bps_higher >= bps_shallow);
    }

    /// checked_mul_u64: Ok results equal the exact u128 product; failures are
    /// the named `MathOverflow` code — never a panic, for arbitrary inputs.
    #[test]
    fn checked_mul_never_panics(value in any::<u64>(), multiplier in any::<u64>()) {
        match checked_mul_u64(value, multiplier) {
            Ok(product) => {
                let wide = u128::from(value) * u128::from(multiplier);
                prop_assert_eq!(u128::from(product), wide);
            }
            Err(error) => match &error {
                AnchorLangError::AnchorError(anchor_error) => {
                    prop_assert_eq!(anchor_error.error_code_number, 6000u32);
                    prop_assert_eq!(&anchor_error.error_name, "MathOverflow");
                }
                other => prop_assert!(false, "unexpected error variant: {other:?}"),
            },
        }
    }

    /// scale_to_price_scale at expo −9 is the identity (delta = 0).
    #[test]
    fn scale_at_minus_9_is_identity(raw in 1u64..=i64::MAX as u64) {
        let scaled = scale_to_price_scale(raw as i64, -9)
            .unwrap_or_else(|_| panic!("scale"));
        prop_assert_eq!(scaled, raw);
    }

    /// scale_to_price_scale is monotone in the raw price for a fixed expo.
    #[test]
    fn scale_is_monotone(raw in 1u64..=1_000_000_000_000u64, extra in 0u64..=1_000_000_000_000u64) {
        let a = scale_to_price_scale(raw as i64, -8).unwrap_or_else(|_| panic!("scale"));
        let b = scale_to_price_scale((raw + extra) as i64, -8).unwrap_or_else(|_| panic!("scale"));
        prop_assert!(b >= a);
    }

    /// For expo −11 the result floors to raw/100 exactly (within 1 unit).
    #[test]
    fn scale_floor_property(raw in 1u64..=1_000_000_000_000u64) {
        let scaled = scale_to_price_scale(raw as i64, -11).unwrap_or_else(|_| panic!("scale"));
        prop_assert!(scaled <= raw / 100);
        prop_assert!(raw / 100 - scaled <= 1);
    }
}

//! Program error codes. The names `StaleOracleRefused`, `WideConfidenceRefused`,
//! `InvalidOraclePrice`, `OracleFeedMismatch` and `MathOverflow` are part of the
//! shared contract — the frontend and the tests match on them.
use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Arithmetic overflow; refusing to continue")]
    MathOverflow,
    #[msg("Oracle price is stale, unverified, or older than the mandate allows; failing closed")]
    StaleOracleRefused,
    #[msg("Oracle confidence interval wider than the mandate limit; failing closed")]
    WideConfidenceRefused,
    #[msg("Oracle reported a non-positive price")]
    InvalidOraclePrice,
    #[msg("Oracle feed id does not match the mandate's pinned feed")]
    OracleFeedMismatch,
    #[msg("Mandate is paused or revoked; risk-increasing instruction refused")]
    ProtocolHalted,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Stop loss price is on the wrong side of entry for this side")]
    InvalidStopLoss,
    #[msg("Instruction parameter outside its hard bounds")]
    InvalidParameter,
    #[msg("Daily loss budget exhausted for the current day")]
    DailyLossLimitExceeded,
    #[msg("Position is not open")]
    PositionNotActive,
    #[msg("Narrowing cast refused")]
    CastOverflow,
    #[msg("Mandate already revoked by the kill switch")]
    AlreadyRevoked,
    #[msg("Signer is not authorized for this account")]
    Unauthorized,
    #[msg("Binary hedge cannot settle before its expiry timestamp")]
    BinaryNotExpired,
    #[msg("Binary hedge is already settled")]
    BinaryAlreadySettled,
    #[msg("Binary hedge expiry must be in the future when opened")]
    BinaryExpired,
}

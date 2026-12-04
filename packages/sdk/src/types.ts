/**
 * AEGIS-PERP shared payload types — the TypeScript source of truth mirrored
 * in `00_GOVERNANCE/api-contract.json`. Tray 2 builds against these exact
 * shapes; field order and names must not drift from the contract.
 *
 * Numeric encoding notes:
 * - `u64`/`i64` values cross the wire as `bigint` (never `number`).
 * - `u16`/`u8`/`bool` fit safely in `number`.
 * - Addresses are base58 and case sensitive — validate with `isAddress()`
 *   from `@solana/kit` before use; never case-normalise them.
 * - Pyth feed ids are 64-char lowercase hex (no `0x` prefix).
 */

/** Position direction. */
export type Side = "long" | "short";

/** Position lifecycle. */
export type PositionStatus = "open" | "stopped" | "hedged";

/** Binary event-hedge outcome (`Yes`/`No` market). */
export type HedgeOutcome = "yes" | "no";

/** Binary event-hedge lifecycle (v1.0.1). */
export type BinaryStatus = "open" | "settled_won" | "settled_lost";

/** Standalone binary `Yes`/`No` event hedge — on-chain `BinaryHedge`, decoded. */
export interface BinaryHedge {
  owner: string;
  binaryId: bigint;
  side: HedgeOutcome;
  /** Pinned Pyth feed (program constant — never instruction data). */
  pythFeedIdHex: string;
  /** Resolve threshold at `PRICE_SCALE` (10^9): `yes` wins when settle ≥ target. */
  targetPrice: bigint;
  /** Unix seconds after which settlement is allowed. */
  expiryTimestamp: bigint;
  /** Stake in lamports (account holds rent + remaining stake). */
  collateralLamports: bigint;
  openedAtTimestamp: bigint;
  status: BinaryStatus;
  /** Price recorded at settlement; `null` while unsettled. */
  settledPrice: bigint | null;
  settledAtTimestamp: bigint | null;
  bump: number;
}

/** Recommended guard action for a simulated price shock. */
export type ShockAction = "none" | "protective_stop" | "binary_hedge";

/** Global guard mandate — on-chain `GuardMandate` account, decoded. */
export interface GuardMandate {
  /** Admin authority (revoked permanently by the kill switch). */
  authority: string;
  /** Reversible pause — blocks risk-increasing instructions only. */
  paused: boolean;
  /** Permanent kill-switch revocation. */
  revoked: boolean;
  /** Daily loss budget, bps of the exposure base (1..10_000). */
  maxDailyLossBps: number;
  /** Max leverage for new positions (1..100). */
  maxLeverage: number;
  /** Adverse move (bps of entry) that fires the binary hedge (1..10_000). */
  autoHedgeThresholdBps: number;
  /** Pinned Pyth feed id — 64 lowercase hex chars, never instruction data. */
  pythFeedIdHex: string;
  /** Oracle freshness bound in seconds (fail closed beyond this). */
  maxPriceAgeSeconds: bigint;
  /** Confidence bound in bps — prices wider than this are refused (≤100). */
  maxConfidenceBps: number;
  /** Monotonic position counter / next PDA seed. */
  positionCount: bigint;
  /** Stopped-position loss bps accrued during `dayIndex`. */
  realizedLossBpsToday: bigint;
  /** `unixTimestamp / 86400` — resets the daily budget when it advances. */
  dayIndex: bigint;
  /** Canonical PDA bump saved at init. */
  bump: number;
}

/** Per-user guarded position — on-chain `PositionHedge` account, decoded. */
export interface PositionHedge {
  owner: string;
  mandate: string;
  positionId: bigint;
  side: Side;
  status: PositionStatus;
  /** Margin committed, quote units (u64). */
  size: bigint;
  /** Entry price at `PRICE_SCALE` (10^9). */
  entryPrice: bigint;
  /** Protective stop price at `PRICE_SCALE` (10^9). */
  stopLossPrice: bigint;
  openedAtTimestamp: bigint;
  /** Set when the protective stop executed (fill = stop level). */
  stoppedAtPrice: bigint | null;
  /** Set when the binary hedge executed: margin × maxLeverage. */
  hedgeNotional: bigint | null;
  /** Set when the binary hedge executed. */
  hedgeOutcome: HedgeOutcome | null;
  bump: number;
}

/** One verified, fresh, confidence-bounded Pyth price. */
export interface PythPriceSnapshot {
  /** 64-char lowercase hex feed id. */
  feedIdHex: string;
  /** Raw Pyth price integer (scale = 10^expo). */
  price: bigint;
  /** Raw Pyth confidence integer (same scale as price). */
  conf: bigint;
  /** Pyth exponent (e.g. -8 for SOL/USD). */
  expo: number;
  publishTimeUnix: bigint;
  /** Price normalised to `PRICE_SCALE` (10^9). */
  priceScaled: bigint;
  /** conf × 10_000 / price. */
  confidenceBps: bigint;
  /** now − publishTimeUnix at capture, seconds. */
  ageSeconds: bigint;
  /** Always `"full"` — anything else is refused on-chain. */
  verificationLevel: "full";
}

/** Outcome of simulating one price shock against a position. */
export interface ShockOutcome {
  /** Signed price change in bps (negative = down). */
  shockBps: number;
  /** Simulated price after the shock at `PRICE_SCALE`. */
  priceAfterScaled: bigint;
  /** Direction-aware adverse move from entry, bps (0 when in profit). */
  adverseMoveBps: number;
  /** Price crossed the protective stop. */
  breachesStop: boolean;
  /** Adverse move reached the auto-hedge threshold. */
  breachesAutoHedge: boolean;
  /** Loss booked if this shock were realised now (stop distance or the
   *  adverse move itself), capped at 10_000 bps of margin. */
  projectedLossBps: number;
  /** What the guard would do: stop > hedge > none. */
  recommendedAction: ShockAction;
}

/** Full result of a shock simulation run — rendered by Tray 2. */
export interface ShockSimulationResult {
  generatedAtUnix: bigint;
  mandate: Pick<
    GuardMandate,
    | "maxDailyLossBps"
    | "autoHedgeThresholdBps"
    | "maxLeverage"
    | "realizedLossBpsToday"
    | "maxPriceAgeSeconds"
    | "maxConfidenceBps"
  >;
  position: Pick<
    PositionHedge,
    "positionId" | "side" | "status" | "size" | "entryPrice" | "stopLossPrice"
  >;
  /** Price the simulation is anchored on (position entry by default). */
  basePriceScaled: bigint;
  shocks: ShockOutcome[];
  worstCase: {
    maxAdverseMoveBps: number;
    projectedLossBps: number;
    recommendedAction: ShockAction;
  };
}

/** One proof entry in the Devnet receipt file (skill §5). */
export interface DevnetReceiptProof {
  /** Stable proof name, e.g. `open_position` or `stale_oracle_refused`. */
  name: string;
  /** Base58 transaction signature (empty while pending). */
  signature: string;
  slot: number;
  /** ISO-8601 UTC block time, or null while pending. */
  blockTimeUtc: string | null;
  /** Solscan / explorer URL for the signature. */
  explorer: string;
  /** What was expected: `success` or `error:<ErrorCodeName>`. */
  expect: string;
  /** What `getTransaction` actually reported. */
  observed: string;
  status: "confirmed" | "pending";
}

/** Verifiable Devnet receipt file — `01_TRAY1_PROTOCOL/devnet-receipts.json`. */
export interface DevnetReceipt {
  cluster: "devnet";
  programId: string;
  /** Program deploy signature (null until deployed). */
  deploySignature: string | null;
  /** sha256 hex of the committed IDL. */
  idlSha256: string;
  anchorVersion: string;
  gitCommit: string | null;
  generatedAtUtc: string;
  status: "complete" | "partial" | "pending";
  proofs: DevnetReceiptProof[];
}

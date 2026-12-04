/**
 * Checked fixed-point helpers — client-side mirror of `programs/aegis-guard
 * /src/math.rs` and `oracle.rs`. Property tests pin both implementations to
 * the same invariants.
 *
 * Rounding policy: adverse moves floor (monotone), scaling floors (never
 * overstates a mark). Every operation is overflow-checked: on failure these
 * helpers throw `AegisMathError` — never silent wrapping.
 */

/** Basis-point denominator: 100% = 10_000 bps. */
export const BPS_DENOMINATOR = 10_000n;

/** Fixed-point price scale (10^9) — matches the on-chain PRICE_SCALE. */
export const PRICE_SCALE = 1_000_000_000n;

/** Exponent of `PRICE_SCALE`. */
export const PRICE_SCALE_EXP = 9;

/** Named math failure (mirrors on-chain `MathOverflow` / `InvalidParameter`). */
export class AegisMathError extends Error {
  readonly code: "MathOverflow" | "InvalidParameter";

  constructor(code: "MathOverflow" | "InvalidParameter", message: string) {
    super(message);
    this.name = "AegisMathError";
    this.code = code;
  }
}

const U64_MAX = (1n << 64n) - 1n;

function require(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new AegisMathError("InvalidParameter", message);
  }
}

/**
 * Adverse move when price falls from `reference` to `current`
 * (`current <= reference`), in bps of `reference`.
 */
export function downsideMoveBps(reference: bigint, current: bigint): bigint {
  require(reference > 0n, "reference must be > 0");
  require(current <= reference, "current must be <= reference for a downside move");
  const dropAmount = reference - current;
  return (dropAmount * BPS_DENOMINATOR) / reference;
}

/**
 * Adverse move when price rises from `reference` to `current`
 * (`current >= reference`), in bps of `reference` (short-side adverse).
 */
export function upsideMoveBps(reference: bigint, current: bigint): bigint {
  require(reference > 0n, "reference must be > 0");
  require(current >= reference, "current must be >= reference for an upside move");
  const riseAmount = current - reference;
  return (riseAmount * BPS_DENOMINATOR) / reference;
}

/** `value × multiplier` with u64 bounds — mirrors `checked_mul_u64`. */
export function checkedMulU64(value: bigint, multiplier: bigint): bigint {
  require(value >= 0n && multiplier >= 0n, "inputs must be non-negative");
  const product = value * multiplier;
  if (product > U64_MAX) {
    throw new AegisMathError("MathOverflow", "u64 multiplication overflow");
  }
  return product;
}

/**
 * Convert a raw Pyth price (integer with `expo`) to `PRICE_SCALE` (10^9).
 * Floors — never overstates a mark price. Mirrors `scale_to_price_scale`.
 */
export function scaleToPriceScale(rawPrice: bigint, expo: number): bigint {
  require(rawPrice > 0n, "raw price must be > 0");
  require(
    Number.isInteger(expo) && expo >= -18 && expo <= 9,
    "expo out of bounds [-18, 9]",
  );
  const delta = PRICE_SCALE_EXP + expo;
  let scaled: bigint;
  if (delta >= 0) {
    scaled = rawPrice * 10n ** BigInt(delta);
  } else {
    scaled = rawPrice / 10n ** BigInt(-delta);
  }
  if (scaled > U64_MAX) {
    throw new AegisMathError("MathOverflow", "scaled price exceeds u64");
  }
  return scaled;
}

/**
 * Direction-aware adverse move from `entryPrice` to `currentPrice`
 * at `PRICE_SCALE`; 0 when the position is in profit.
 */
export function adverseMoveBps(
  side: "long" | "short",
  entryPrice: bigint,
  currentPrice: bigint,
): bigint {
  if (side === "long") {
    return currentPrice < entryPrice
      ? downsideMoveBps(entryPrice, currentPrice)
      : 0n;
  }
  return currentPrice > entryPrice
    ? upsideMoveBps(entryPrice, currentPrice)
    : 0n;
}

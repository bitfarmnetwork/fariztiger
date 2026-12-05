import {
  adverseMoveBps,
  checkedMulU64,
  BPS_DENOMINATOR,
  PRICE_SCALE,
} from "../../../../packages/sdk/lib/math";
import { simulateShock } from "../../../../packages/sdk/lib/shock";
import type { GuardMandate, Side } from "../../../../packages/sdk/lib/types";
export { adverseMoveBps, checkedMulU64, simulateShock, PRICE_SCALE };
export const BPS = BPS_DENOMINATOR;
export const QUOTE_SCALE = 1_000_000n;
export function decimal(value: string, scale = QUOTE_SCALE): bigint {
  if (!/^\d+(\.\d*)?$/.test(value))
    throw new Error("Enter a non-negative decimal amount");
  const [whole, fraction = ""] = value.split(".");
  const digits = scale.toString().length - 1;
  if (fraction.length > digits)
    throw new Error(`Use at most ${digits} decimal places`);
  const parsed =
    checkedMulU64(BigInt(whole), scale) + BigInt(fraction.padEnd(digits, "0"));
  return checkedMulU64(parsed, 1n);
}
export function money(value: bigint, scale = QUOTE_SCALE, places = 2): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const displayScale = 10n ** BigInt(places);
  const units = (absolute * displayScale) / scale;
  return `${negative ? "-" : ""}$${(units / displayScale).toLocaleString("en-US")}.${(units % displayScale).toString().padStart(places, "0")}`;
}
function ceilDivide(value: bigint, denominator: bigint) {
  return (value + denominator - 1n) / denominator;
}
export function ticketRisk(
  collateral: bigint,
  leverage: number,
  entry: bigint,
  side: Side,
  stopBps: number,
  feeBps: number,
  slippageBps: number,
) {
  if (
    collateral <= 0n ||
    entry <= 0n ||
    !Number.isInteger(leverage) ||
    leverage < 1 ||
    leverage > 100
  )
    throw new Error("Positive size and entry required; leverage 1–100×");
  for (const bound of [stopBps, feeBps, slippageBps])
    if (!Number.isInteger(bound) || bound < 0 || bound > 10000)
      throw new Error("Invalid basis-point bound");
  if (stopBps === 0 || stopBps === 10000)
    throw new Error("Stop distance must be 1–9999 bps");
  const notional = checkedMulU64(collateral, BigInt(leverage));
  const openFee = ceilDivide(notional * BigInt(feeBps), BPS);
  const closeFee = openFee;
  const slippage = ceilDivide(notional * BigInt(slippageBps), BPS);
  const maxLoss = collateral + openFee + closeFee + slippage;
  const liquidationDistance = ceilDivide(entry, BigInt(leverage));
  const guard =
    (entry * (BPS + (side === "long" ? -1n : 1n) * BigInt(stopBps))) / BPS;
  if (guard <= 0n) throw new Error("Stop price rounds to zero");
  checkedMulU64(guard, 1n);
  return {
    collateral,
    notional,
    openFee,
    closeFee,
    slippage,
    maxLoss,
    maxLossBps: ceilDivide(maxLoss * BPS, collateral),
    liquidation:
      side === "long"
        ? entry - liquidationDistance
        : entry + liquidationDistance,
    guard,
  };
}
export function shockComparison(args: {
  entry: bigint;
  collateral: bigint;
  leverage: number;
  side: Side;
  stopBps: number;
  shockBps: number;
  mandate: Pick<
    GuardMandate,
    | "maxDailyLossBps"
    | "autoHedgeThresholdBps"
    | "maxLeverage"
    | "realizedLossBpsToday"
    | "maxPriceAgeSeconds"
    | "maxConfidenceBps"
  >;
}) {
  const { entry, collateral, leverage, side, stopBps, shockBps, mandate } =
    args;
  if (!Number.isInteger(shockBps) || shockBps < -5000 || shockBps > 5000)
    throw new Error("Shock outside ±50%");
  const ticket = ticketRisk(collateral, leverage, entry, side, stopBps, 0, 0);
  const result = simulateShock(
    mandate,
    {
      positionId: 0n,
      side,
      status: "open",
      size: collateral,
      entryPrice: entry,
      stopLossPrice: ticket.guard,
    },
    [shockBps],
    entry,
    0n,
  ).shocks[0];
  const pnl =
    (collateral *
      BigInt(leverage) *
      (result.priceAfterScaled - entry) *
      (side === "long" ? 1n : -1n)) /
    entry;
  const equity = collateral + pnl;
  const liquidated = equity <= 0n;
  const guardLoss = (collateral * BigInt(result.projectedLossBps)) / BPS;
  return {
    result,
    unprotectedPnl: liquidated ? -collateral : pnl,
    unprotectedRemaining: liquidated ? 0n : equity,
    liquidated,
    guardedRemaining:
      result.adverseMoveBps > 0 ? collateral - guardLoss : collateral,
    stopToLiquidationBuffer: side === "long" ? ticket.guard - ticket.liquidation : ticket.liquidation - ticket.guard,
    distanceToLiquidation:
      side === "long"
        ? result.priceAfterScaled - ticket.liquidation
        : ticket.liquidation - result.priceAfterScaled,
  };
}
export function eventRisk(
  contracts: bigint,
  premiumMicros: bigint,
  feeBps: number,
) {
  if (
    contracts <= 0n ||
    premiumMicros <= 0n ||
    premiumMicros >= QUOTE_SCALE ||
    !Number.isInteger(feeBps) ||
    feeBps < 0 ||
    feeBps > 10000
  )
    throw new Error("Contracts > 0; premium must be between $0 and $1");
  const premium = checkedMulU64(contracts, premiumMicros);
  const fees = ceilDivide(premium * BigInt(feeBps), BPS);
  return {
    premium,
    fees,
    maxLoss: premium + fees,
    maxLossBps: ceilDivide((premium + fees) * BPS, premium),
  };
}

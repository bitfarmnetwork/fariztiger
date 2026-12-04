/**
 * Shock simulation — pure, deterministic client-side mirror of the on-chain
 * guard decision (stop > hedge > none) so Tray 2 can preview outcomes.
 * Property tests pin monotonicity and threshold behaviour.
 */
import { adverseMoveBps, BPS_DENOMINATOR, downsideMoveBps, upsideMoveBps } from "./math.js";
import type {
  GuardMandate,
  PositionHedge,
  ShockAction,
  ShockOutcome,
  ShockSimulationResult,
} from "./types.js";

/** Shock ladder in bps of price: -50% … +50% in 5% steps (41 points). */
export const DEFAULT_SHOCKS_BPS: ReadonlyArray<number> = Array.from(
  { length: 21 },
  (_, index) => (index - 10) * 500,
);

function decideAction(
  breachesStop: boolean,
  breachesAutoHedge: boolean,
): ShockAction {
  if (breachesStop) {
    return "protective_stop";
  }
  if (breachesAutoHedge) {
    return "binary_hedge";
  }
  return "none";
}

/**
 * Simulate each shock against `position` under `mandate` limits.
 * Anchored on `basePriceScaled` (defaults to the position entry price).
 */
export function simulateShock(
  mandate: Pick<
    GuardMandate,
    | "maxDailyLossBps"
    | "autoHedgeThresholdBps"
    | "maxLeverage"
    | "realizedLossBpsToday"
    | "maxPriceAgeSeconds"
    | "maxConfidenceBps"
  >,
  position: Pick<
    PositionHedge,
    "positionId" | "side" | "status" | "size" | "entryPrice" | "stopLossPrice"
  >,
  shocksBps: ReadonlyArray<number> = DEFAULT_SHOCKS_BPS,
  basePriceScaled: bigint = position.entryPrice,
  generatedAtUnix: bigint = BigInt(Math.floor(Date.now() / 1000)),
): ShockSimulationResult {
  if (basePriceScaled <= 0n) {
    throw new RangeError("basePriceScaled must be > 0");
  }

  const shocks: ShockOutcome[] = shocksBps.map((shockBps) => {
    // priceAfter = base × (1 + shockBps / 10_000)  — floored at 1 unit.
    const multiplier = 10_000n + BigInt(shockBps);
    const scaledMultiplier = multiplier < 0n ? 0n : multiplier;
    let priceAfterScaled = (basePriceScaled * scaledMultiplier) / 10_000n;
    if (shockBps !== 0 && priceAfterScaled < 1n) {
      priceAfterScaled = 1n;
    }

    const adverse = adverseMoveBps(
      position.side,
      position.entryPrice,
      priceAfterScaled,
    );

    const breachesStop =
      position.status === "open" &&
      (position.side === "long"
        ? priceAfterScaled <= position.stopLossPrice
        : priceAfterScaled >= position.stopLossPrice);
    const breachesAutoHedge =
      position.status === "open" &&
      !breachesStop &&
      adverse >= BigInt(mandate.autoHedgeThresholdBps);

    // Loss if realised now: stop distance when the stop is hit, otherwise
    // the adverse move itself — capped at 100% of margin.
    let projectedLossBps: number;
    if (breachesStop) {
      const stopDistance =
        position.side === "long"
          ? downsideMoveBps(position.entryPrice, position.stopLossPrice)
          : upsideMoveBps(position.entryPrice, position.stopLossPrice);
      projectedLossBps = Number(
        stopDistance > BPS_DENOMINATOR ? BPS_DENOMINATOR : stopDistance,
      );
    } else {
      projectedLossBps = Number(
        adverse > BPS_DENOMINATOR ? BPS_DENOMINATOR : adverse,
      );
    }

    return {
      shockBps,
      priceAfterScaled,
      adverseMoveBps: Number(adverse),
      breachesStop,
      breachesAutoHedge,
      projectedLossBps,
      recommendedAction: decideAction(breachesStop, breachesAutoHedge),
    };
  });

  const worstCase = shocks.reduce(
    (accumulator, outcome) => {
      if (
        outcome.projectedLossBps > accumulator.projectedLossBps ||
        (outcome.projectedLossBps === accumulator.projectedLossBps &&
          priority(outcome.recommendedAction) >
            priority(accumulator.recommendedAction))
      ) {
        return {
          maxAdverseMoveBps: outcome.adverseMoveBps,
          projectedLossBps: outcome.projectedLossBps,
          recommendedAction: outcome.recommendedAction,
        };
      }
      return accumulator;
    },
    {
      maxAdverseMoveBps: 0,
      projectedLossBps: 0,
      recommendedAction: "none" as ShockAction,
    },
  );

  return {
    generatedAtUnix,
    mandate,
    position: {
      positionId: position.positionId,
      side: position.side,
      status: position.status,
      size: position.size,
      entryPrice: position.entryPrice,
      stopLossPrice: position.stopLossPrice,
    },
    basePriceScaled,
    shocks,
    worstCase,
  };
}

function priority(action: ShockAction): number {
  if (action === "protective_stop") {
    return 2;
  }
  if (action === "binary_hedge") {
    return 1;
  }
  return 0;
}

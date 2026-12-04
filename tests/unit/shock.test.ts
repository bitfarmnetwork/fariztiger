/**
 * Shock simulation properties — the client mirror must decide exactly like
 * the on-chain guard: stop > hedge > none, thresholds inclusive.
 */
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  DEFAULT_SHOCKS_BPS,
  simulateShock,
} from "../../packages/sdk/src/shock.js";
import type { GuardMandate, PositionHedge } from "../../packages/sdk/src/types.js";

const mandateFixture: Pick<
  GuardMandate,
  | "maxDailyLossBps"
  | "autoHedgeThresholdBps"
  | "maxLeverage"
  | "realizedLossBpsToday"
  | "maxPriceAgeSeconds"
  | "maxConfidenceBps"
> = {
  maxDailyLossBps: 2_000,
  autoHedgeThresholdBps: 750,
  maxLeverage: 5,
  realizedLossBpsToday: 0n,
  maxPriceAgeSeconds: 60n,
  maxConfidenceBps: 100,
};

function longPosition(overrides?: Partial<PositionHedge>): PositionHedge {
  return {
    owner: "Owner1111111111111111111111111111111111111",
    mandate: "Mandate11111111111111111111111111111111111",
    positionId: 0n,
    side: "long",
    status: "open",
    size: 1_000_000n,
    entryPrice: 100_000_000_000n,
    stopLossPrice: 95_000_000_000n,
    openedAtTimestamp: 0n,
    stoppedAtPrice: null,
    hedgeNotional: null,
    hedgeOutcome: null,
    bump: 255,
    ...overrides,
  };
}

describe("simulateShock", () => {
  test("default ladder is 21 symmetric points from -50% to +50% in 5% steps", () => {
    expect(DEFAULT_SHOCKS_BPS).toHaveLength(21);
    expect(DEFAULT_SHOCKS_BPS[0]).toBe(-5_000);
    expect(DEFAULT_SHOCKS_BPS[10]).toBe(0);
    expect(DEFAULT_SHOCKS_BPS[20]).toBe(5_000);
  });

  test("stop breach at exactly the stop level (inclusive)", () => {
    const result = simulateShock(mandateFixture, longPosition(), [0]);
    expect(result.shocks).toHaveLength(1);
    // zero shock stays at entry: no stop, no hedge
    expect(result.shocks[0]?.recommendedAction).toBe("none");

    // price exactly at the stop (−5%) must fire the protective stop
    const atStop = simulateShock(mandateFixture, longPosition(), [-500]);
    expect(atStop.shocks[0]?.breachesStop).toBe(true);
    expect(atStop.shocks[0]?.recommendedAction).toBe("protective_stop");
    // loss = stop distance = 500 bps
    expect(atStop.shocks[0]?.projectedLossBps).toBe(500);
  });

  test("auto-hedge fires between stop and threshold boundaries (inclusive)", () => {
    // −4% = 400 bps: above the 750? no — below threshold → none
    const below = simulateShock(mandateFixture, longPosition(), [-400]);
    expect(below.shocks[0]?.recommendedAction).toBe("none");
    // −7.5% = 750 bps exactly → hedge (inclusive) — but that is below the
    // 95.0 stop? 92.5 < 95.0 → stop wins. Widen the stop for this check.
    const wide = longPosition({ stopLossPrice: 50_000_000_000n });
    const atThreshold = simulateShock(mandateFixture, wide, [-750]);
    expect(atThreshold.shocks[0]?.breachesStop).toBe(false);
    expect(atThreshold.shocks[0]?.breachesAutoHedge).toBe(true);
    expect(atThreshold.shocks[0]?.recommendedAction).toBe("binary_hedge");
    // just below threshold → none
    const justBelow = simulateShock(mandateFixture, wide, [-749]);
    expect(justBelow.shocks[0]?.recommendedAction).toBe("none");
  });

  test("short positions flip the breach direction", () => {
    const short = longPosition({
      side: "short",
      stopLossPrice: 105_000_000_000n,
    });
    const up = simulateShock(mandateFixture, short, [500]);
    expect(up.shocks[0]?.breachesStop).toBe(true);
    expect(up.shocks[0]?.recommendedAction).toBe("protective_stop");
    // a drop is profit for the short
    const down = simulateShock(mandateFixture, short, [-500]);
    expect(down.shocks[0]?.adverseMoveBps).toBe(0);
    expect(down.shocks[0]?.recommendedAction).toBe("none");
  });

  test("property: deeper adverse shocks never reduce projected loss", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -5_000, max: -1 }),
        fc.integer({ min: -5_000, max: -1 }),
        (shallowShock, deepShock) => {
          fc.pre(deepShock <= shallowShock);
          const result = simulateShock(
            mandateFixture,
            longPosition({ stopLossPrice: 1n }),
            [shallowShock, deepShock],
          );
          const [first, second] = result.shocks;
          if (first === undefined || second === undefined) {
            return false;
          }
          return second.projectedLossBps >= first.projectedLossBps;
        },
      ),
      { numRuns: 300 },
    );
  });

  test("property: every shock's projected loss is capped at 10_000 bps", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10_000, max: 10_000 }),
        (shockBps) => {
          const result = simulateShock(
            mandateFixture,
            longPosition({ stopLossPrice: 1n }),
            [shockBps],
          );
          const outcome = result.shocks[0];
          return (
            outcome !== undefined &&
            outcome.projectedLossBps >= 0 &&
            outcome.projectedLossBps <= 10_000
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  test("worstCase reflects the maximum projected loss in the ladder", () => {
    const result = simulateShock(mandateFixture, longPosition());
    const maxLoss = Math.max(...result.shocks.map((s) => s.projectedLossBps));
    expect(result.worstCase.projectedLossBps).toBe(maxLoss);
    expect(result.worstCase.recommendedAction).toBe("protective_stop");
  });

  test("closed positions never breach (status gate mirrors PositionNotActive)", () => {
    const closed = longPosition({ status: "stopped" });
    const result = simulateShock(mandateFixture, closed, [-9_000]);
    expect(result.shocks[0]?.breachesStop).toBe(false);
    expect(result.shocks[0]?.breachesAutoHedge).toBe(false);
    expect(result.shocks[0]?.recommendedAction).toBe("none");
  });
});

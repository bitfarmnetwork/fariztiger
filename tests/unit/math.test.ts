/**
 * Property tests for the SDK math mirror — same invariants as the Rust
 * proptest suite, so client simulation and on-chain logic cannot drift.
 */
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  AegisMathError,
  adverseMoveBps,
  checkedMulU64,
  downsideMoveBps,
  scaleToPriceScale,
  upsideMoveBps,
  BPS_DENOMINATOR,
} from "../../packages/sdk/src/math.js";

describe("downsideMoveBps", () => {
  test("never exceeds 10_000 bps for arbitrary non-negative pairs", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: (1n << 63n) - 1n }),
        fc.bigInt({ min: 0n, max: (1n << 63n) - 1n }),
        (reference, current) => {
          fc.pre(reference > 0n);
          const [low, high] =
            current <= reference ? [current, reference] : [reference, current];
          const bps = downsideMoveBps(high, low);
          return bps >= 0n && bps <= BPS_DENOMINATOR;
        },
      ),
      { numRuns: 300 },
    );
  });

  test("monotone: deeper drops never read smaller", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1_000n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        (reference, shallow, depth) => {
          fc.pre(shallow <= depth);
          const shallowLoss = reference > shallow ? reference - shallow : 0n;
          const deepLoss = reference > depth ? reference - depth : 0n;
          fc.pre(deepLoss >= shallowLoss);
          const bpsShallow = downsideMoveBps(reference, reference - shallowLoss);
          const bpsDeep = downsideMoveBps(reference, reference - deepLoss);
          return bpsDeep >= bpsShallow;
        },
      ),
      { numRuns: 300 },
    );
  });

  test("exact: a 5% drop is 500 bps on round references", () => {
    expect(downsideMoveBps(1_000_000n, 950_000n)).toBe(500n);
    expect(downsideMoveBps(100_000_000_000n, 95_000_000_000n)).toBe(500n);
  });

  test("rejects current above reference (invalid direction)", () => {
    expect(() => downsideMoveBps(100n, 101n)).toThrow(AegisMathError);
  });
});

describe("upsideMoveBps", () => {
  test("monotone: larger rises never read smaller", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1_000n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        (reference, shallow, depth) => {
          fc.pre(shallow <= depth);
          const bpsShallow = upsideMoveBps(reference, reference + shallow);
          const bpsHigh = upsideMoveBps(reference, reference + depth);
          return bpsHigh >= bpsShallow;
        },
      ),
      { numRuns: 300 },
    );
  });

  test("exact: a 10% rise against a short is 1000 bps", () => {
    expect(upsideMoveBps(1_000_000n, 1_100_000n)).toBe(1_000n);
  });
});

describe("checkedMulU64", () => {
  test("Ok results equal the exact product; overflow throws MathOverflow", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: (1n << 64n) - 1n }),
        fc.bigInt({ min: 0n, max: (1n << 64n) - 1n }),
        (value, multiplier) => {
          const product = value * multiplier;
          if (product > (1n << 64n) - 1n) {
            try {
              checkedMulU64(value, multiplier);
              return false; // must have thrown
            } catch (thrown) {
              return (
                thrown instanceof AegisMathError &&
                thrown.code === "MathOverflow"
              );
            }
          }
          return checkedMulU64(value, multiplier) === product;
        },
      ),
      { numRuns: 300 },
    );
  });

  test("u64::MAX × 5 overflows exactly like the on-chain path", () => {
    const u64Max = (1n << 64n) - 1n;
    expect(() => checkedMulU64(u64Max, 5n)).toThrow(AegisMathError);
    try {
      checkedMulU64(u64Max, 5n);
      expect.unreachable("must throw");
    } catch (thrown) {
      expect(thrown).toBeInstanceOf(AegisMathError);
      expect((thrown as AegisMathError).code).toBe("MathOverflow");
    }
  });
});

describe("scaleToPriceScale", () => {
  test("expo -9 is the identity", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: (1n << 63n) - 1n }), (raw) => {
        return scaleToPriceScale(raw, -9) === raw;
      }),
      { numRuns: 200 },
    );
  });

  test("monotone in the raw price for a fixed expo", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        (raw, extra) => {
          const a = scaleToPriceScale(raw, -8);
          const b = scaleToPriceScale(raw + extra, -8);
          return b >= a;
        },
      ),
      { numRuns: 200 },
    );
  });

  test("floors: expo -11 yields raw/100 within one unit", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: 10n ** 15n }), (raw) => {
        const scaled = scaleToPriceScale(raw, -11);
        return scaled <= raw / 100n && raw / 100n - scaled <= 1n;
      }),
      { numRuns: 200 },
    );
  });

  test("rejects raw <= 0 and out-of-bound expo", () => {
    expect(() => scaleToPriceScale(0n, -8)).toThrow(AegisMathError);
    expect(() => scaleToPriceScale(-1n, -8)).toThrow(AegisMathError);
    expect(() => scaleToPriceScale(1n, -19)).toThrow(AegisMathError);
    expect(() => scaleToPriceScale(1n, 10)).toThrow(AegisMathError);
  });

  test("SOL/USD example: raw 10_000_000_000 @ expo -8 → 100.0 at 10^9", () => {
    expect(scaleToPriceScale(10_000_000_000n, -8)).toBe(100_000_000_000n);
  });
});

describe("adverseMoveBps", () => {
  test("direction-aware: long profits on rises, short profits on drops", () => {
    const entry = 100_000_000_000n;
    expect(adverseMoveBps("long", entry, 95_000_000_000n)).toBe(500n);
    expect(adverseMoveBps("long", entry, 105_000_000_000n)).toBe(0n);
    expect(adverseMoveBps("short", entry, 105_000_000_000n)).toBe(500n);
    expect(adverseMoveBps("short", entry, 95_000_000_000n)).toBe(0n);
  });

  test("property: in-profit prices always read 0", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1_000n, max: 10n ** 15n }),
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.boolean(),
        (entry, move, isLong) => {
          const current = isLong ? entry + move : entry - move;
          const side = isLong ? ("long" as const) : ("short" as const);
          const currentSafe = current > 0n ? current : 1n;
          return adverseMoveBps(side, entry, currentSafe) === 0n;
        },
      ),
      { numRuns: 300 },
    );
  });
});

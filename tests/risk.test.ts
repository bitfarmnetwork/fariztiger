import { describe, expect, test } from "vitest";
import fc from "fast-check";
import {
  decimal,
  money,
  ticketRisk,
  eventRisk,
  shockComparison,
  PRICE_SCALE,
  QUOTE_SCALE,
} from "../apps/web/src/risk";
import {
  checkedMulU64,
  downsideMoveBps,
  scaleToPriceScale,
} from "../packages/sdk/src/math";
import { simulateShock } from "../packages/sdk/src/shock";
import type { GuardMandate } from "../packages/sdk/src/types";
import contract from "../00_GOVERNANCE/api-contract.json";
import { testMandate } from "./scenario-inputs";
const entry = 100n * PRICE_SCALE;
describe("fixed-point ticket math", () => {
  test("parses and formats exact quote units without floating-point money", () => {
    expect(decimal("100.000001")).toBe(100000001n);
    expect(money(100000001n, QUOTE_SCALE, 6)).toBe("$100.000001");
    expect(decimal("100", PRICE_SCALE)).toBe(entry);
  });
  test("rejects excess precision, negative and exponent amounts", () => {
    expect(() => decimal("1.0000001")).toThrow();
    expect(() => decimal("-1")).toThrow();
    expect(() => decimal("1e8")).toThrow();
    expect(() => decimal("18446744073709.551616")).toThrow();
  });
  test("calculates all loss components with conservative rounding", () => {
    const result = ticketRisk(decimal("100"), 10, entry, "long", 350, 5, 50);
    expect(result.notional).toBe(decimal("1000"));
    expect(result.maxLoss).toBe(decimal("106"));
    expect(result.maxLossBps).toBe(10600n);
    expect(result.liquidation).toBe(90n * PRICE_SCALE);
    expect(result.guard).toBe(96500000000n);
    expect(result.openFee).toBe(decimal("0.5"));
  });
  test("short-side guard and liquidation are above entry", () => {
    const result = ticketRisk(decimal("100"), 10, entry, "short", 350, 0, 0);
    expect(result.liquidation).toBe(110n * PRICE_SCALE);
    expect(result.guard).toBe(103500000000n);
  });
  test("fractional quote-unit fees round up instead of understating the bound", () => {
    const result = ticketRisk(1n, 1, entry, "long", 350, 1, 1);
    expect(result.maxLoss).toBe(4n);
    expect(result.maxLossBps).toBe(40000n);
  });
  test("invalid size and out-of-range bounds are refused", () => {
    expect(() => ticketRisk(0n, 10, entry, "long", 350, 5, 50)).toThrow();
    expect(() => ticketRisk(10n, 0, entry, "long", 350, 5, 50)).toThrow();
    expect(() => ticketRisk(10n, 10, entry, "long", 0, 5, 50)).toThrow();
    expect(() => ticketRisk(10n, 10, entry, "long", 350, -1, 50)).toThrow();
  });
  test("u64 overflow follows SDK checked math", () => {
    expect(() => checkedMulU64((1n << 64n) - 1n, 2n)).toThrow(/overflow/);
    expect(() =>
      ticketRisk((1n << 64n) - 1n, 10, entry, "long", 350, 5, 50),
    ).toThrow();
  });
  test("Pyth normalization mirrors authoritative SDK", () => {
    expect(scaleToPriceScale(123456789n, -8)).toBe(1234567890n);
    expect(() => scaleToPriceScale(-1n, -8)).toThrow();
  });
  test("binary max loss includes all paid premium plus fees, no invented payout", () => {
    const result = eventRisk(10n, decimal("0.4"), 25);
    expect(result.premium).toBe(decimal("4"));
    expect(result.maxLoss).toBe(decimal("4.01"));
    expect(result.maxLossBps).toBe(10025n);
  });
  test("invalid binary prices/amounts fail closed", () => {
    expect(() => eventRisk(0n, 1n, 0)).toThrow();
    expect(() => eventRisk(1n, QUOTE_SCALE, 0)).toThrow();
    expect(() => eventRisk(1n, -1n, 0)).toThrow();
  });
});
describe("shock engine and SDK parity", () => {
  test("uses the SDK stop > hedge > none decision and exact integer loss", () => {
    const comparison = shockComparison({
      entry,
      collateral: decimal("100"),
      leverage: 10,
      side: "long",
      stopBps: 350,
      shockBps: -1200,
      mandate: testMandate,
    });
    const direct = simulateShock(
      testMandate,
      {
        positionId: 0n,
        side: "long",
        status: "open",
        size: decimal("100"),
        entryPrice: entry,
        stopLossPrice: 96500000000n,
      },
      [-1200],
      entry,
      0n,
    );
    expect(comparison.result).toEqual(direct.shocks[0]);
    expect(comparison.liquidated).toBe(true);
    expect(comparison.unprotectedRemaining).toBe(0n);
    expect(comparison.guardedRemaining).toBe(decimal("96.5"));
  });
  test("unprotected and guard losses are monotonic over all 101 adverse shock steps for both sides", () => {
    for (const side of ["long", "short"] as const) {
      let previousUnprotected = decimal("100");
      let previousGuarded = decimal("100");
      for (let adverse = 0; adverse <= 5000; adverse += 50) {
        const comparison = shockComparison({
          entry,
          collateral: decimal("100"),
          leverage: 10,
          side,
          stopBps: 350,
          shockBps: side === "long" ? -adverse : adverse,
          mandate: testMandate,
        });
        expect(comparison.unprotectedRemaining).toBeLessThanOrEqual(
          previousUnprotected,
        );
        expect(comparison.guardedRemaining).toBeLessThanOrEqual(
          previousGuarded,
        );
        previousUnprotected = comparison.unprotectedRemaining;
        previousGuarded = comparison.guardedRemaining;
      }
    }
  });
  test("liquidation boundary is inclusive and directionally consistent", () => {
    for (const side of ["long", "short"] as const) {
      for (const adverse of [999, 1000, 1001]) {
        const comparison = shockComparison({
          entry,
          collateral: decimal("100"),
          leverage: 10,
          side,
          stopBps: 350,
          shockBps: side === "long" ? -adverse : adverse,
          mandate: testMandate,
        });
        expect(comparison.liquidated).toBe(adverse >= 1000);
        expect(comparison.distanceToLiquidation <= 0n).toBe(
          comparison.liquidated,
        );
      }
    }
  });
  test("property: adverse bps floor matches exact integer formula across positive prices", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 1_000_000_000_000n }),
        fc.integer({ min: 0, max: 5000 }),
        (reference, shock) => {
          const current = (reference * (10000n - BigInt(shock))) / 10000n;
          expect(downsideMoveBps(reference, current)).toBe(
            ((reference - current) * 10000n) / reference,
          );
        },
      ),
      { numRuns: 300 },
    );
  });
  test("hedge record is not a bought binary payout", () => {
    const comparison = shockComparison({
      entry,
      collateral: decimal("100"),
      leverage: 10,
      side: "long",
      stopBps: 1000,
      shockBps: -700,
      mandate: testMandate,
    });
    expect(comparison.result.recommendedAction).toBe("binary_hedge");
    expect(comparison.guardedRemaining).toBe(decimal("93"));
  });
  test("shocks outside supported slider range refuse", () => {
    expect(() =>
      shockComparison({
        entry,
        collateral: 1n,
        leverage: 10,
        side: "long",
        stopBps: 350,
        shockBps: -5001,
        mandate: testMandate,
      }),
    ).toThrow();
  });
});

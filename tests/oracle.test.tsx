import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  oracleStatus,
  walletVersionError,
  type Feed,
  type OraclePolicy,
} from "../apps/web/src/lib/oracle";
import { OracleBanner } from "../apps/web/src/components/OracleBanner";
import metadata from "./sources/pyth-sol-metadata.json";
const feedId = metadata.find(
  (item) => item.attributes.symbol === "Crypto.SOL/USD",
)!.id;
// Arithmetic boundary inputs, not a claimed price snapshot.
const priceInput: Feed = {
  symbol: "SOL/USD",
  id: feedId,
  price: "10000",
  conf: "100",
  expo: -2,
  publishTime: 1000,
};
const policy: OraclePolicy = {
  feedId,
  maxAge: 60,
  maxConfidenceBps: 100,
  fetchedAt: 1000,
};
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
describe("fail-closed oracle", () => {
  test("initial unknown, missing data/policy, and disconnected all refuse", () => {
    expect(oracleStatus(undefined, null, 1000, false)).toBe(
      "STALE_ORACLE_REFUSED",
    );
    expect(oracleStatus(priceInput, null, 1000, true)).toBe(
      "STALE_ORACLE_REFUSED",
    );
    expect(oracleStatus(priceInput, policy, 1000, false)).toBe(
      "STALE_ORACLE_REFUSED",
    );
  });
  test("freshness inclusive boundary matches contract and expires one second later", () => {
    expect(oracleStatus(priceInput, policy, 1060, true)).toBe("FRESH");
    expect(oracleStatus(priceInput, policy, 1061, true)).toBe(
      "STALE_ORACLE_REFUSED",
    );
  });
  test("wide confidence is refused with exact on-chain floor arithmetic", () => {
    expect(
      oracleStatus({ ...priceInput, conf: "101" }, policy, 1000, true),
    ).toBe("WIDE_CONFIDENCE_REFUSED");
    expect(oracleStatus(priceInput, policy, 1000, true)).toBe("FRESH");
  });
  test("wrong feed, future timestamp, non-positive price and invalid integers refuse", () => {
    expect(
      oracleStatus({ ...priceInput, id: "different" }, policy, 1000, true),
    ).toBe("STALE_ORACLE_REFUSED");
    expect(
      oracleStatus({ ...priceInput, publishTime: 1001 }, policy, 1000, true),
    ).toBe("STALE_ORACLE_REFUSED");
    expect(
      oracleStatus({ ...priceInput, price: "0" }, policy, 1000, true),
    ).toBe("STALE_ORACLE_REFUSED");
    expect(
      oracleStatus({ ...priceInput, price: "invalid" }, policy, 1000, true),
    ).toBe("STALE_ORACLE_REFUSED");
  });
  test("stale configuration cannot authorize a fresh feed", () => {
    expect(
      oracleStatus({ ...priceInput, publishTime: 1061 }, policy, 1061, true),
    ).toBe("STALE_ORACLE_REFUSED");
  });
  test("banner renders initial disabled unknown state", () => {
    render(<OracleBanner policy={null} connected={false} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "STALE_ORACLE_REFUSED",
    );
  });
  test("banner watchdog re-arms when updates stop, without a network event", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1000_000));
    render(<OracleBanner feed={priceInput} policy={policy} connected />);
    expect(screen.getByRole("status").textContent).toContain("within mandate");
    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByRole("alert").textContent).toContain(
      "STALE_ORACLE_REFUSED",
    );
  });
  test("wide banner is distinct from freshness failure", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1000_000));
    render(
      <OracleBanner
        feed={{ ...priceInput, conf: "101" }}
        policy={policy}
        connected
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "WIDE_CONFIDENCE_REFUSED",
    );
  });
});
describe("wallet v1 gate", () => {
  test("v0-only or unknown wallet has actionable error", () => {
    expect(walletVersionError(new Set(["legacy", 0]))).toContain(
      "can't sign v1",
    );
    expect(walletVersionError(undefined)).toContain("Update it");
  });
  test("v1 capability explicitly enables the version gate", () => {
    expect(walletVersionError(new Set([1]))).toBeNull();
  });
});

test('fresh reference banner does not misrepresent funded binary escrow as non-custodial',()=>{
 const now=Math.floor(Date.now()/1000);
 render(<OracleBanner feed={{...priceInput,publishTime:now}} policy={{...policy,fetchedAt:now}} connected/>);
 expect(screen.getByRole('status').textContent).toContain('Mainnet Pyth reference');
 expect(screen.getByRole('status').textContent).toContain('separate Devnet oracle');
 expect(screen.getByRole('status').textContent).not.toContain('no custody');
});

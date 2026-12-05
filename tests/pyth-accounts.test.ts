// @vitest-environment node
import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import {
  decodePythAccount,
  PRICE_ACCOUNTS,
} from "../apps/web/src/lib/pyth-accounts";
import { oracleStatus } from "../apps/web/src/lib/oracle";
// Recorded getMultipleAccounts response, api.mainnet-beta.solana.com,
// confirmed slot477511671. Historical test fixture, never runtime data.
const response = JSON.parse(
  readFileSync("verification/clay/mainnet-accounts.json", "utf8"),
);
test("decodes all three actual Mainnet receiver accounts with pinned identities", () => {
  for (const [i, item] of PRICE_ACCOUNTS.entries()) {
    const account = response.result.value[i];
    const value = decodePythAccount(
      Buffer.from(account.data[0], "base64"),
      account.owner,
      item.id,
    );
    expect(value.id).toBe(item.id);
    expect(BigInt(value.price)).toBeGreaterThan(0n);
    expect(value.expo).toBe(-8);
  }
});
test("owner, discriminator, feed identity, partial verification and truncated data fail closed", () => {
  const account = response.result.value[0],
    bytes = Buffer.from(account.data[0], "base64");
  expect(() => decodePythAccount(bytes, "wrong", PRICE_ACCOUNTS[0].id)).toThrow(
    "owner",
  );
  expect(() =>
    decodePythAccount(bytes, account.owner, PRICE_ACCOUNTS[1].id),
  ).toThrow("identity");
  expect(() =>
    decodePythAccount(
      bytes.subarray(0, 100),
      account.owner,
      PRICE_ACCOUNTS[0].id,
    ),
  ).toThrow("layout");
  const bad = Buffer.from(bytes);
  bad[0] = 0;
  expect(() =>
    decodePythAccount(bad, account.owner, PRICE_ACCOUNTS[0].id),
  ).toThrow("layout");
  const partial = Buffer.from(bytes);
  partial[40] = 0;
  expect(() =>
    decodePythAccount(partial, account.owner, PRICE_ACCOUNTS[0].id),
  ).toThrow("full verification");
});
test("real account price refuses on expiration or future publish time", () => {
  const account = response.result.value[0];
  const feed = {
    ...decodePythAccount(
      Buffer.from(account.data[0], "base64"),
      account.owner,
      PRICE_ACCOUNTS[0].id,
    ),
    symbol: "SOL/USD",
  };
  const policy = {
    feedId: feed.id,
    maxAge: 60,
    maxConfidenceBps: 100,
    fetchedAt: feed.publishTime,
  };
  expect(oracleStatus(feed, policy, feed.publishTime + 61, true)).toBe(
    "STALE_ORACLE_REFUSED",
  );
  expect(oracleStatus(feed, policy, feed.publishTime - 1, true)).toBe(
    "STALE_ORACLE_REFUSED",
  );
  expect(oracleStatus(feed, policy, feed.publishTime, true)).toBe("FRESH");
});

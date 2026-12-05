import { HermesClient } from "@pythnetwork/hermes-client";
import { readMandate } from "./server";
import { oracleStatus, type Feed, type OraclePolicy } from "./oracle";
export const hermes = new HermesClient("https://hermes.pyth.network", {
  timeout: 8000,
  httpRetries: 0,
  accessToken: process.env.PYTH_HERMES_ACCESS_TOKEN,
});
export async function loadOraclePolicy(): Promise<OraclePolicy> {
  const mandate = await readMandate();
  return {
    feedId: mandate.pythFeedIdHex,
    maxAge: Number(mandate.maxPriceAgeSeconds),
    maxConfidenceBps: mandate.maxConfidenceBps,
    fetchedAt: Math.floor(Date.now() / 1000),
  };
}
export async function discoverFeeds(policy: OraclePolicy | null) {
  return Promise.all(
    ["SOL/USD", "BTC/USD", "ETH/USD"].map(async (symbol) => {
      const metadata = await hermes.getPriceFeeds({
        query: symbol,
        assetType: "crypto",
        fetchOptions: { cache: "no-store" },
      });
      const exact = metadata.find(
        (item) => item.attributes.symbol === `Crypto.${symbol}`,
      );
      if (!exact) throw new Error(`Pyth feed unavailable: ${symbol}`);
      return {
        symbol,
        id: symbol === "SOL/USD" && policy ? policy.feedId : exact.id,
      };
    }),
  );
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
// Hermes SSE is untrusted network input. Require all three exact feeds; never merge
// partial updates with old ticks and describe that mixture as a fresh snapshot.
export function parseHermesUpdate(
  value: unknown,
  selected: Array<{ id: string; symbol: string }>,
): Array<Feed> {
  if (!record(value) || !Array.isArray(value.parsed))
    throw new Error("Malformed Hermes update");
  const parsed = value.parsed;
  return selected.map((item) => {
    const found = parsed.find(
      (entry: unknown) => record(entry) && entry.id === item.id,
    ) as unknown;
    if (!record(found) || !record(found.price))
      throw new Error(`Missing Pyth update: ${item.symbol}`);
    const price = found.price;
    if (
      typeof price.price !== "string" ||
      typeof price.conf !== "string" ||
      typeof price.expo !== "number" ||
      !Number.isInteger(price.expo) ||
      typeof price.publish_time !== "number" ||
      !Number.isInteger(price.publish_time)
    )
      throw new Error("Malformed Pyth price");
    return {
      ...item,
      price: price.price,
      conf: price.conf,
      expo: price.expo,
      publishTime: price.publish_time,
    };
  });
}
export function oracleSnapshot(
  feeds: Array<Feed>,
  policy: OraclePolicy | null,
  transport: string,
) {
  const now = Math.floor(Date.now() / 1000);
  return {
    source: "Pyth Hermes",
    transport,
    feeds,
    policy,
    receivedAt: now,
    status: oracleStatus(
      feeds.find((feed) => feed.symbol === "SOL/USD"),
      policy,
      now,
      true,
    ),
  };
}

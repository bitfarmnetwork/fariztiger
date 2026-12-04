/**
 * Off-chain Pyth price capture via Hermes → `PythPriceSnapshot`.
 * The on-chain program re-verifies independently; this snapshot is for
 * Tray 2 display and shock simulation only — never trusted for settlement.
 */
import { HermesClient } from "@pythnetwork/hermes-client";

import { HERMES_URL, PYTH_SOL_USD_FEED_ID_HEX } from "./config/addresses.js";
import { scaleToPriceScale } from "./math.js";
import type { PythPriceSnapshot } from "./types.js";

/** Shared Hermes client (REST — no websocket needed for spot snapshots). */
export function createHermesClient(baseUrl: string = HERMES_URL): HermesClient {
  return new HermesClient(baseUrl, {});
}

/** Raw binary update batch exactly as Hermes returns it (base64 messages). */
export interface HermesBinaryUpdate {
  encoding: "base64" | "hex";
  data: string[];
}

interface HermesParsedPrice {
  id: string;
  price: {
    price: string;
    conf: string;
    expo: number;
    publish_time: number;
  };
  ema_price?: {
    price: string;
    conf: string;
    expo: number;
    publish_time: number;
  };
  metadata?: {
    slot?: number;
    proof_available_time?: number;
    prev_publish_time?: number;
  };
}

/**
 * Fetch the latest parsed + binary update for the pinned SOL/USD feed.
 * Returns both the typed snapshot and the raw binary batch (the binary is
 * what gets posted on-chain through the Pyth receiver in devnet proofs).
 */
export async function fetchSolUsdSnapshot(
  client: HermesClient = createHermesClient(),
  feedIdHex: string = PYTH_SOL_USD_FEED_ID_HEX,
  nowUnixSeconds: bigint = BigInt(Math.floor(Date.now() / 1000)),
): Promise<{ snapshot: PythPriceSnapshot; binary: HermesBinaryUpdate }> {
  const response = await client.getLatestPriceUpdates([feedIdHex], {
    parsed: true,
  });

  const parsed = (response as { parsed?: Array<HermesParsedPrice> }).parsed;
  const binary = (response as { binary?: HermesBinaryUpdate }).binary;
  const entry = parsed?.[0];
  if (entry === undefined || entry.price === undefined) {
    throw new Error("Hermes returned no parsed price for the pinned feed");
  }
  if (binary === undefined || binary.data.length === 0) {
    throw new Error("Hermes returned no binary update for the pinned feed");
  }
  if (entry.id.toLowerCase() !== feedIdHex.toLowerCase()) {
    // Feed ids are hex; the comparison is exact after lowercasing BOTH sides
    // of a hex string only (hex has no case semantics — base58 addresses are
    // NEVER normalised this way).
    throw new Error(`Hermes feed mismatch: expected ${feedIdHex}, got ${entry.id}`);
  }

  const price = BigInt(entry.price.price);
  const conf = BigInt(entry.price.conf);
  const expo = entry.price.expo;
  const publishTime = BigInt(entry.price.publish_time);
  const priceScaled = scaleToPriceScale(price, expo);
  const confidenceBps =
    price > 0n ? (conf * 10_000n) / price : 0n;
  const ageSeconds =
    nowUnixSeconds > publishTime ? nowUnixSeconds - publishTime : 0n;

  const snapshot: PythPriceSnapshot = {
    feedIdHex: feedIdHex.toLowerCase(),
    price,
    conf,
    expo,
    publishTimeUnix: publishTime,
    priceScaled,
    confidenceBps,
    ageSeconds,
    verificationLevel: "full",
  };
  return { snapshot, binary };
}

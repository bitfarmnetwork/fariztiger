import { address, createSolanaRpc } from "@solana/kit";
import { oracleStatus, type Feed, type OraclePolicy } from "./oracle";
import { readMandate } from "./server";
import { resolveRpc } from "./rpc-endpoints";
async function loadOraclePolicy(): Promise<OraclePolicy> {
  const mandate = await readMandate();
  return {
    feedId: mandate.pythFeedIdHex,
    maxAge: Number(mandate.maxPriceAgeSeconds),
    maxConfidenceBps: mandate.maxConfidenceBps,
    fetchedAt: Math.floor(Date.now() / 1000),
  };
}
export const PRICE_ACCOUNTS = [
  {
    symbol: "SOL/USD",
    account: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
    id: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  },
  {
    symbol: "BTC/USD",
    account: "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo",
    id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  },
  {
    symbol: "ETH/USD",
    account: "42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC",
    id: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
  },
] as const;
const OWNER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
const DISCRIMINATOR = [34, 241, 35, 99, 157, 126, 244, 205];
export function decodePythAccount(
  bytes: Uint8Array,
  owner: string,
  expectedFeedId: string,
) {
  if (owner !== OWNER) throw new Error("Pyth receiver owner mismatch");
  if (
    bytes.length < 133 ||
    !DISCRIMINATOR.every((byte, index) => bytes[index] === byte)
  )
    throw new Error("Invalid PriceUpdateV2 layout");
  if (bytes[40] !== 1) throw new Error("Pyth full verification required");
  const id = Buffer.from(bytes.slice(41, 73)).toString("hex");
  if (id !== expectedFeedId) throw new Error("Pyth feed identity mismatch");
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const price = data.getBigInt64(73, true),
    conf = data.getBigUint64(81, true),
    expo = data.getInt32(89, true);
  const publishTime = Number(data.getBigInt64(93, true));
  if (
    price <= 0n ||
    expo < -18 ||
    expo > 9 ||
    !Number.isSafeInteger(publishTime) ||
    publishTime <= 0
  )
    throw new Error("Invalid Pyth price or timestamp");
  return {
    id,
    price: price.toString(),
    conf: conf.toString(),
    expo,
    publishTime,
  };
}
let cached: {
  expires: number;
  value: Awaited<ReturnType<typeof readSnapshot>>;
} | null = null;
let pending: Promise<Awaited<ReturnType<typeof readSnapshot>>> | null = null;
async function readSnapshot() {
  const policy: OraclePolicy = await loadOraclePolicy();
  if (policy.feedId !== PRICE_ACCOUNTS[0].id)
    throw new Error("Mandate SOL feed does not match supplied Mainnet account");
  const mainnet = await resolveRpc("mainnet");
  const rpc = createSolanaRpc(mainnet.url);
  const result = await rpc
    .getMultipleAccounts(
      PRICE_ACCOUNTS.map((item) => address(item.account)),
      { encoding: "base64", commitment: "confirmed" },
    )
    .send({ abortSignal: AbortSignal.timeout(8000) });
  const feeds: Array<
    Feed & { account: string; owner: string; network: string; status: string }
  > = [];
  const errors: Array<string> = [];
  const now = Math.floor(Date.now() / 1000);
  for (const [index, item] of PRICE_ACCOUNTS.entries()) {
    try {
      const account = result.value[index];
      if (!account || account.executable)
        throw new Error("Pyth price account missing or executable");
      const decoded = decodePythAccount(
        new Uint8Array(Buffer.from(account.data[0], "base64")),
        account.owner,
        item.id,
      );
      const feed = { ...decoded, symbol: item.symbol };
      feeds.push({
        ...feed,
        account: item.account,
        owner: account.owner,
        network: "mainnet-beta",
        status: oracleStatus(feed, { ...policy, feedId: item.id }, now, true),
      });
    } catch (error: unknown) {
      errors.push(
        `${item.symbol}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const status = oracleStatus(
    feeds.find((feed) => feed.symbol === "SOL/USD"),
    policy,
    now,
    true,
  );
  return {
    source: "Pyth on-chain · Solana Mainnet",
    sourceUrl: "https://pyth.network",
    transport:
      mainnet.source === "private"
        ? "Mainnet getMultipleAccounts · private RPC"
        : "Mainnet getMultipleAccounts · public RPC",
    feeds,
    policy,
    status,
    receivedAt: now,
    contextSlot: Number(result.context.slot),
    referenceOnly: true,
    executionEligible: false,
    executionReason:
      "Mainnet reference prices are not Devnet transaction oracle accounts.",
    errors,
  };
}
export async function mainnetSnapshot() {
  if (cached && cached.expires > Date.now()) return cached.value;
  if (!pending) pending = readSnapshot();
  try {
    const value = await pending;
    cached = { expires: Date.now() + 4000, value };
    return value;
  } finally {
    pending = null;
  }
}

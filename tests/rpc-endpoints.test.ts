// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  GENESIS_HASH,
  PUBLIC_RPC,
  resetRpcClassification,
  resolveRpc,
} from "../apps/web/src/lib/rpc-endpoints";
import { AEGIS_GUARD_PROGRAM_ADDRESS } from "../packages/sdk/lib/config/addresses";

// Hermetic: fake JSON-RPC endpoints keyed by URL. No network.
const MAINNET_URL = "https://mainnet.example-rpc.test/?api-key=SECRET_MAIN";
const DEVNET_URL = "https://devnet.example-rpc.test/?api-key=SECRET_DEV";
const BROKEN_URL = "https://broken.example-rpc.test/?api-key=SECRET_BROKEN";
const UNAUTHORIZED_URL = "https://devnet.example-rpc.test/?api-key=SECRET_BADKEY";
const upstreamCalls: Array<{ url: string; method: string }> = [];

function fakeFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      id: unknown;
      method: string;
    };
    upstreamCalls.push({ url, method: body.method });
    if (url === BROKEN_URL) throw new Error(`connect ECONNREFUSED ${url}`);
    if (url === UNAUTHORIZED_URL)
      return new Response("Unauthorized", { status: 401 });
    const genesis =
      url === MAINNET_URL || url === PUBLIC_RPC.mainnet
        ? GENESIS_HASH.mainnet
        : GENESIS_HASH.devnet;
    const result =
      body.method === "getGenesisHash" ? genesis : { context: { slot: 1 }, value: 7 };
    return Response.json({ jsonrpc: "2.0", id: body.id, result });
  });
}

const SAVED = { ...process.env };
beforeEach(() => {
  upstreamCalls.length = 0;
  resetRpcClassification();
  vi.stubGlobal("fetch", fakeFetch());
  for (const key of Object.keys(process.env))
    if (key.startsWith("H_") || key.startsWith("SOLANA_")) delete process.env[key];
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL = PUBLIC_RPC.devnet;
  process.env.NEXT_PUBLIC_CLUSTER = "devnet";
  process.env.NEXT_PUBLIC_PROGRAM_ID = AEGIS_GUARD_PROGRAM_ADDRESS;
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...SAVED };
});

test("no private env vars: both clusters use public RPC without probing", async () => {
  expect(await resolveRpc("mainnet")).toEqual({
    url: PUBLIC_RPC.mainnet,
    source: "public",
    envKey: null,
  });
  expect((await resolveRpc("devnet")).url).toBe(PUBLIC_RPC.devnet);
  expect(upstreamCalls).toHaveLength(0);
});

test("a Mainnet-only private URL is used for Mainnet and never for Devnet", async () => {
  process.env.H_RPC_URL = MAINNET_URL;
  expect(await resolveRpc("mainnet")).toEqual({
    url: MAINNET_URL,
    source: "private",
    envKey: "H_RPC_URL",
  });
  expect(await resolveRpc("devnet")).toMatchObject({
    url: PUBLIC_RPC.devnet,
    source: "public",
  });
});

test("clusters are assigned by genesis hash, not by env var name", async () => {
  process.env.H_Gatekeeper_RPC_URL = DEVNET_URL;
  process.env.H_RPC_URL = MAINNET_URL;
  process.env.H_WebSocket_URL = "wss://mainnet.example-rpc.test/?api-key=X";
  expect((await resolveRpc("devnet")).envKey).toBe("H_Gatekeeper_RPC_URL");
  expect((await resolveRpc("mainnet")).envKey).toBe("H_RPC_URL");
  // ws:// URL is never probed
  expect(upstreamCalls.some((call) => call.url.startsWith("wss:"))).toBe(false);
});

test("an unreachable private URL falls back to public", async () => {
  process.env.H_RPC_URL = BROKEN_URL;
  expect(await resolveRpc("mainnet")).toMatchObject({ source: "public" });
});

test("relay: status hides URLs; disallowed methods, batches and foreign gPA are refused", async () => {
  process.env.H_RPC_URL = DEVNET_URL;
  const { GET, POST } = await import("../apps/web/app/api/rpc/route");
  const status = await (await GET()).text();
  expect(JSON.parse(status)).toEqual({
    mainnet: "public",
    devnet: "private",
    endpoints: { H_RPC_URL: "devnet" },
  });
  expect(status).not.toContain("SECRET");

  const post = (body: unknown) =>
    POST(
      new Request("https://app.test/api/rpc", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  expect((await post({ jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [] })).status).toBe(403);
  expect((await post([{ jsonrpc: "2.0", id: 1, method: "getSlot" }])).status).toBe(400);
  expect(
    (await post({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params: ["11111111111111111111111111111111"] })).status,
  ).toBe(403);

  const ok = await post({ jsonrpc: "2.0", id: 9, method: "getSlot", params: [] });
  expect(ok.status).toBe(200);
  expect(upstreamCalls.at(-1)).toEqual({ url: DEVNET_URL, method: "getSlot" });
});

test("relay: upstream failure never leaks the private URL", async () => {
  process.env.SOLANA_DEVNET_RPC_URL = DEVNET_URL;
  const { POST } = await import("../apps/web/app/api/rpc/route");
  await resolveRpc("devnet"); // classify while healthy
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error(`fetch failed ${DEVNET_URL}`);
  }));
  const response = await POST(
    new Request("https://app.test/api/rpc", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getSlot", params: [] }),
    }),
  );
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("SECRET");
});

test("diagnostics explain rejected values without exposing them", async () => {
  process.env.SOLANA_DEVNET_RPC_URL = `[${DEVNET_URL}](${MAINNET_URL})`; // pasted markdown link
  process.env.H_Gatekeeper_RPC_URL = UNAUTHORIZED_URL;
  process.env.H_RPC_URL = ` "${MAINNET_URL}" `; // stray quotes/whitespace are tolerated
  process.env.H_Secure_RPC_URL = MAINNET_URL; // same URL as H_RPC_URL
  const { GET } = await import("../apps/web/app/api/rpc/route");
  const text = await (await GET()).text();
  expect(text).not.toContain("SECRET");
  expect(JSON.parse(text)).toEqual({
    mainnet: "private",
    devnet: "public",
    endpoints: {
      SOLANA_DEVNET_RPC_URL: "invalid_format",
      H_Gatekeeper_RPC_URL: "http_401",
      H_RPC_URL: "mainnet",
      H_Secure_RPC_URL: "duplicate_of_H_RPC_URL",
    },
  });
});

test("genesis hashes match the Solana SDK cluster constants (32-byte base58)", () => {
  // solana-sdk genesis_config.rs ClusterType::get_genesis_hash
  expect(GENESIS_HASH).toEqual({
    mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
    devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  });
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  for (const hash of Object.values(GENESIS_HASH)) {
    let value = 0n;
    for (const char of hash) value = value * 58n + BigInt(ALPHABET.indexOf(char));
    expect(value.toString(16).length).toBeGreaterThan(56); // ~32 bytes, not truncated
    expect(value < 1n << 256n).toBe(true);
  }
});

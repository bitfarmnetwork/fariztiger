// Devnet JSON-RPC relay for the browser.
//
// The browser never sees the private RPC URL or its API key; it posts JSON-RPC here and the
// server forwards to the genesis-verified Devnet endpoint (private if configured, otherwise
// public). To keep the owner's RPC credits from being used as an open relay, only the methods
// this app actually calls are allowed, getProgramAccounts is limited to the Aegis program,
// batches are refused, bodies are size-capped and each IP is rate-limited per instance.
//
// GET returns which kind of endpoint each cluster uses ("private" | "public") and, per env var,
// the detected cluster or failure reason (e.g. http_401, timeout). Never URLs or keys.
import { AEGIS_GUARD_PROGRAM_ADDRESS } from "../../../../../packages/sdk/lib/config/addresses";
import { resolveRpc, rpcDiagnostics } from "../../../src/lib/rpc-endpoints";

export const dynamic = "force-dynamic";

const ALLOWED_METHODS = new Set([
  "getAccountInfo",
  "getBalance",
  "getBlockHeight",
  "getFeeForMessage",
  "getLatestBlockhash",
  "getMinimumBalanceForRentExemption",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getSignatureStatuses",
  "getSlot",
  "sendTransaction",
  "simulateTransaction",
]);
const MAX_BODY_BYTES = 64 * 1024;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 120;
const hits = new Map<string, { start: number; count: number }>();

const noStore = { "Cache-Control": "no-store" };
function rpcError(id: unknown, code: number, message: string, status: number) {
  return Response.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status, headers: noStore },
  );
}

function limited(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQUESTS_PER_WINDOW;
}

export async function GET() {
  const [mainnet, devnet, endpoints] = await Promise.all([
    resolveRpc("mainnet"),
    resolveRpc("devnet"),
    rpcDiagnostics(),
  ]);
  // endpoints: env var name -> detected cluster or failure reason. Never URLs or keys.
  return Response.json(
    { mainnet: mainnet.source, devnet: devnet.source, endpoints },
    { headers: noStore },
  );
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(ip)) return rpcError(null, -32005, "Rate limited", 429);

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES)
    return rpcError(null, -32600, "Request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return rpcError(null, -32600, "Batch or invalid request refused", 400);
  const { id, method, params } = body as {
    id?: unknown;
    method?: unknown;
    params?: unknown;
  };
  if (typeof method !== "string" || !ALLOWED_METHODS.has(method))
    return rpcError(id, -32601, "Method not allowed by this relay", 403);
  if (
    method === "getProgramAccounts" &&
    (!Array.isArray(params) || params[0] !== AEGIS_GUARD_PROGRAM_ADDRESS)
  )
    return rpcError(id, -32602, "getProgramAccounts limited to Aegis program", 403);

  try {
    const { url } = await resolveRpc("devnet");
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: id ?? 1, method, params }),
      signal: AbortSignal.timeout(10_000),
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json", ...noStore },
    });
  } catch {
    // Never echo upstream errors: they could contain the private URL.
    return rpcError(id, -32603, "Devnet RPC unavailable", 502);
  }
}

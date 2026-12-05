// Server-only RPC endpoint selection.
//
// Private RPC URLs (e.g. Helius, which embed an API key) are read from server-side env vars
// only. They are never prefixed NEXT_PUBLIC_, never returned in responses and never logged.
// Because the env var names do not say which cluster a URL serves, each candidate is
// classified by its genesis hash (getGenesisHash) before use, so a Mainnet URL can never be
// used for Devnet reads or vice versa.
import { createSolanaRpc } from "@solana/kit";

export type Cluster = "mainnet" | "devnet";
export type RpcSource = "private" | "public";

// Known genesis hashes, from the Solana SDK (genesis_config.rs, ClusterType::get_genesis_hash).
export const GENESIS_HASH: Record<Cluster, string> = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
};

export const PUBLIC_RPC: Record<Cluster, string> = {
  mainnet: "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
};

// Candidate env vars in priority order. Explicit per-cluster overrides first, then the
// owner's Helius variables (Gatekeeper is Helius' low-latency edge; Secure RPC is last).
export const PRIVATE_RPC_ENV_KEYS = [
  "SOLANA_MAINNET_RPC_URL",
  "SOLANA_DEVNET_RPC_URL",
  "H_Gatekeeper_RPC_URL",
  "H_RPC_URL",
  "H_Secure_RPC_URL",
] as const;

type Candidate = { envKey: string; url: string };
type Resolved = { url: string; source: RpcSource; envKey: string | null };
/**
 * Per-env-var diagnosis, safe to expose: it never contains the URL or API key.
 * cluster name | invalid_format | duplicate | unknown_cluster | timeout | http_<status> |
 * rpc_error[_<code>] | unreachable
 */
export type Diagnosis = string;
type Classification = {
  byCluster: Map<Cluster, Candidate>;
  diagnostics: Record<string, Diagnosis>;
};

const RETRY_AFTER_MS = 60_000;
let classification: {
  at: number;
  value: Promise<Classification>;
} | null = null;

/** Accept a pasted URL with stray quotes/whitespace; reject anything that is not https. */
export function normalizeRpcUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const url = raw.trim().replace(/^["'<]+|["'>]+$/g, "").trim();
  return /^https:\/\/[^\s"'<>()[\]]+$/i.test(url) ? url : null;
}

function candidates(env: NodeJS.ProcessEnv): {
  list: Array<Candidate>;
  diagnostics: Record<string, Diagnosis>;
} {
  const seen = new Map<string, string>();
  const list: Array<Candidate> = [];
  const diagnostics: Record<string, Diagnosis> = {};
  for (const envKey of PRIVATE_RPC_ENV_KEYS) {
    const raw = env[envKey];
    if (!raw?.trim()) continue;
    const url = normalizeRpcUrl(raw);
    if (!url) {
      diagnostics[envKey] = "invalid_format";
      continue;
    }
    const first = seen.get(url);
    if (first) {
      diagnostics[envKey] = `duplicate_of_${first}`;
      continue;
    }
    seen.set(url, envKey);
    list.push({ envKey, url });
  }
  return { list, diagnostics };
}

function describeError(error: unknown): Diagnosis {
  const value = error as {
    name?: string;
    context?: { statusCode?: unknown; __code?: unknown; code?: unknown };
    cause?: unknown;
  };
  if (value?.name === "AbortError" || value?.name === "TimeoutError")
    return "timeout";
  const status = value?.context?.statusCode;
  if (typeof status === "number") return `http_${status}`;
  const code = value?.context?.__code ?? value?.context?.code;
  if (typeof code === "number") return `rpc_error_${code}`;
  if (value?.cause) return describeError(value.cause);
  return "unreachable";
}

export function clusterForGenesis(hash: string): Cluster | null {
  if (hash === GENESIS_HASH.mainnet) return "mainnet";
  if (hash === GENESIS_HASH.devnet) return "devnet";
  return null;
}

async function classify(
  list: Array<Candidate>,
  diagnostics: Record<string, Diagnosis>,
): Promise<Classification> {
  const results = await Promise.all(
    list.map(async (candidate) => {
      try {
        const hash = await createSolanaRpc(candidate.url)
          .getGenesisHash()
          .send({ abortSignal: AbortSignal.timeout(4000) });
        const cluster = clusterForGenesis(hash);
        return { candidate, cluster, diagnosis: cluster ?? "unknown_cluster" };
      } catch (error: unknown) {
        return { candidate, cluster: null, diagnosis: describeError(error) };
      }
    }),
  );
  const byCluster = new Map<Cluster, Candidate>();
  const all = { ...diagnostics };
  for (const { candidate, cluster, diagnosis } of results) {
    all[candidate.envKey] = diagnosis;
    if (cluster && !byCluster.has(cluster)) byCluster.set(cluster, candidate);
  }
  return { byCluster, diagnostics: all };
}

function classification_(env: NodeJS.ProcessEnv): Promise<Classification> | null {
  const { list, diagnostics } = candidates(env);
  if (!list.length && !Object.keys(diagnostics).length) return null;
  if (!classification || Date.now() - classification.at > RETRY_AFTER_MS) {
    const value = classify(list, diagnostics);
    classification = { at: Date.now(), value };
    // Keep a fully successful classification; otherwise retry after RETRY_AFTER_MS.
    void value.then((result) => {
      if (result.byCluster.size === list.length && classification)
        classification.at = Number.POSITIVE_INFINITY;
    });
  }
  return classification.value;
}

/** Safe diagnostics for GET /api/rpc: env var name -> cluster or failure reason. */
export async function rpcDiagnostics(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, Diagnosis>> {
  const pending = classification_(env);
  return pending ? (await pending).diagnostics : {};
}

/** Resolve the RPC URL for a cluster: a verified private endpoint, else the public one. */
export async function resolveRpc(
  cluster: Cluster,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Resolved> {
  const fallback: Resolved = {
    url:
      cluster === "devnet"
        ? env.NEXT_PUBLIC_SOLANA_RPC_URL || PUBLIC_RPC.devnet
        : PUBLIC_RPC.mainnet,
    source: "public",
    envKey: null,
  };
  const pending = classification_(env);
  if (!pending) return fallback;
  const found = (await pending).byCluster.get(cluster);
  return found
    ? { url: found.url, source: "private", envKey: found.envKey }
    : fallback;
}

/** Test hook. */
export function resetRpcClassification(): void {
  classification = null;
}

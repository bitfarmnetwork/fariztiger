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

export const GENESIS_HASH: Record<Cluster, string> = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VRtcHNXCjhyctqtEmyG",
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

const RETRY_AFTER_MS = 60_000;
let classification: {
  at: number;
  value: Promise<Map<Cluster, Candidate>>;
} | null = null;

function candidates(env: NodeJS.ProcessEnv): Array<Candidate> {
  const seen = new Set<string>();
  const list: Array<Candidate> = [];
  for (const envKey of PRIVATE_RPC_ENV_KEYS) {
    const url = env[envKey]?.trim();
    if (!url || seen.has(url)) continue;
    if (!/^https:\/\//i.test(url)) continue; // ws(s):// and malformed values are skipped
    seen.add(url);
    list.push({ envKey, url });
  }
  return list;
}

export function clusterForGenesis(hash: string): Cluster | null {
  if (hash === GENESIS_HASH.mainnet) return "mainnet";
  if (hash === GENESIS_HASH.devnet) return "devnet";
  return null;
}

async function classify(
  list: Array<Candidate>,
): Promise<Map<Cluster, Candidate>> {
  const results = await Promise.all(
    list.map(async (candidate) => {
      try {
        const hash = await createSolanaRpc(candidate.url)
          .getGenesisHash()
          .send({ abortSignal: AbortSignal.timeout(4000) });
        return { candidate, cluster: clusterForGenesis(hash) };
      } catch {
        return { candidate, cluster: null };
      }
    }),
  );
  const map = new Map<Cluster, Candidate>();
  for (const { candidate, cluster } of results)
    if (cluster && !map.has(cluster)) map.set(cluster, candidate);
  return map;
}

/** Resolve the RPC URL for a cluster: a verified private endpoint, else the public one. */
export async function resolveRpc(
  cluster: Cluster,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Resolved> {
  const list = candidates(env);
  const fallback: Resolved = {
    url:
      cluster === "devnet"
        ? env.NEXT_PUBLIC_SOLANA_RPC_URL || PUBLIC_RPC.devnet
        : PUBLIC_RPC.mainnet,
    source: "public",
    envKey: null,
  };
  if (!list.length) return fallback;
  if (!classification || Date.now() - classification.at > RETRY_AFTER_MS) {
    const value = classify(list);
    classification = { at: Date.now(), value };
    // Only keep a classification that found something; otherwise retry after RETRY_AFTER_MS.
    void value.then((map) => {
      if (map.size === list.length && classification)
        classification.at = Number.POSITIVE_INFINITY;
    });
  }
  const found = (await classification.value).get(cluster);
  return found
    ? { url: found.url, source: "private", envKey: found.envKey }
    : fallback;
}

/** Test hook. */
export function resetRpcClassification(): void {
  classification = null;
}

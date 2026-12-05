// Browser-side Devnet RPC URL. In the browser all JSON-RPC goes through the same-origin
// /api/rpc relay so a private (API-keyed) endpoint configured on the server is never exposed.
// During SSR/tests without a window, fall back to the public Devnet URL.
export function browserRpcUrl(): string {
  if (
    typeof window !== "undefined" &&
    /^https?:/.test(window.location?.origin ?? "")
  )
    return `${window.location.origin}/api/rpc`;
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
}

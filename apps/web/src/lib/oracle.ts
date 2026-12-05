export interface Feed {
  symbol: string;
  id: string;
  price: string;
  conf: string;
  expo: number;
  publishTime: number;
}
export interface OraclePolicy {
  feedId: string;
  maxAge: number;
  maxConfidenceBps: number;
  fetchedAt: number;
}
export function oracleStatus(
  feed: Feed | undefined,
  policy: OraclePolicy | null,
  now: number,
  connected: boolean,
): string {
  if (!connected || !feed || !policy) return "STALE_ORACLE_REFUSED";
  if (
    now - policy.fetchedAt > policy.maxAge ||
    feed.id !== policy.feedId ||
    now - feed.publishTime > policy.maxAge ||
    feed.publishTime > now
  )
    return "STALE_ORACLE_REFUSED";
  try {
    const price = BigInt(feed.price);
    const confidence = BigInt(feed.conf);
    if (price <= 0n || confidence < 0n) return "STALE_ORACLE_REFUSED";
    if ((confidence * 10000n) / price > BigInt(policy.maxConfidenceBps))
      return "WIDE_CONFIDENCE_REFUSED";
    return "FRESH";
  } catch {
    return "STALE_ORACLE_REFUSED";
  }
}
export function walletVersionError(
  versions: ReadonlySet<string | number> | undefined,
): string | null {
  return versions?.has(1)
    ? null
    : "Your wallet can't sign v1 transactions yet. Update it.";
}

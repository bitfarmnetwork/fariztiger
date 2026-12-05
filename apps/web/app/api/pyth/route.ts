import { json } from "../../../src/lib/server";
import { ensureError } from "../../../src/lib/errors";
import { mainnetSnapshot } from "../../../src/lib/pyth-accounts";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const snapshot = await mainnetSnapshot();
    return json(snapshot, snapshot.status === "FRESH" ? 200 : 503);
  } catch (error: unknown) {
    return json(
      {
        source: "Pyth on-chain · Solana Mainnet",
        feeds: [],
        policy: null,
        status: "STALE_ORACLE_REFUSED",
        executionEligible: false,
        error: ensureError(error).message,
      },
      503,
    );
  }
}

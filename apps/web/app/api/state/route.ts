import { json, readMandate, wire } from "../../../src/lib/server";
import { ensureError } from "../../../src/lib/errors";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return json({
      mandate: wire(await readMandate()),
      fetchedAt: Math.floor(Date.now() / 1000),
    });
  } catch (error: unknown) {
    return json({ mandate: null, error: ensureError(error).message }, 503);
  }
}

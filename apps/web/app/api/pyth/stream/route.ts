import { mainnetSnapshot } from "../../../../src/lib/pyth-accounts";
import { ensureError } from "../../../../src/lib/errors";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  const encoder = new TextEncoder();
  let stop = () => {};
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let timer: ReturnType<typeof setTimeout>;
        const emit = (value: unknown) => {
          if (!closed)
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(value)}\n\n`),
            );
        };
        stop = () => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          clearTimeout(deadline);
          request.signal.removeEventListener("abort", stop);
          controller.close();
        };
        const deadline = setTimeout(() => {
          emit({
            feeds: [],
            policy: null,
            status: "STALE_ORACLE_REFUSED",
            executionEligible: false,
            error: "On-chain observation stream renewal required",
          });
          stop();
        }, 55_000);
        request.signal.addEventListener("abort", stop, { once: true });
        async function cycle() {
          try {
            emit(await mainnetSnapshot());
          } catch (error: unknown) {
            emit({
              feeds: [],
              policy: null,
              status: "STALE_ORACLE_REFUSED",
              executionEligible: false,
              error: ensureError(error).message,
            });
          }
          if (!closed) timer = setTimeout(cycle, 5000);
        }
        await cycle();
      },
      cancel() {
        stop();
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    },
  );
}

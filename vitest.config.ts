// Node 20 lacks Map.groupBy / Object.groupBy; vitest 5's failure reporter
// calls them. Polyfill here — this config module loads in the main thread
// before any reporter runs.
type GroupByFn<T> = (items: Iterable<T>, keyFn: (item: T) => PropertyKey) => Map<PropertyKey, T[]>;

function polyfillGroupBy(): void {
  const mapGroupBy = Map.groupBy as unknown as GroupByFn<unknown> | undefined;
  if (typeof mapGroupBy !== "function") {
    Object.defineProperty(Map, "groupBy", {
      configurable: true,
      writable: true,
      value: function groupBy<T>(
        items: Iterable<T>,
        keyFn: (item: T) => PropertyKey,
      ): Map<PropertyKey, T[]> {
        const map = new Map<PropertyKey, T[]>();
        for (const item of items) {
          const key = keyFn(item);
          const group = map.get(key);
          if (group === undefined) {
            map.set(key, [item]);
          } else {
            group.push(item);
          }
        }
        return map;
      },
    });
  }
  if (typeof (Object as { groupBy?: unknown }).groupBy !== "function") {
    Object.defineProperty(Object, "groupBy", {
      configurable: true,
      writable: true,
      value: function groupBy<T>(
        items: Iterable<T>,
        keyFn: (item: T) => PropertyKey,
      ): { yes: T[]; no: T[] } & Record<string, T[]> {
        // Minimal shape used by vitest: groups keyed by the callback result.
        const result: Record<string, T[]> & { yes: T[]; no: T[] } = {
          yes: [],
          no: [],
        };
        for (const item of items) {
          const key = String(keyFn(item));
          const group = result[key];
          if (group === undefined) {
            result[key] = [item];
          } else {
            group.push(item);
          }
        }
        return result;
      },
    });
  }
}

polyfillGroupBy();

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Real transaction tests can take a while (LiteSVM setup, devnet RPC).
    testTimeout: 120_000,
    hookTimeout: 180_000,
    // Devnet integration tests talk to the network; keep them serial.
    fileParallelism: false,
  },
});

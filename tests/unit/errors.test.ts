/**
 * Error decoding surfaces program codes by name (skill §3): exact names,
 * no fuzzy matching, safe extraction from arbitrary thrown shapes.
 */
import { describe, expect, test } from "vitest";

import {
  AEGIS_ERROR_CODES,
  describeAegisError,
  ensureError,
  extractCustomErrorCode,
} from "../../packages/sdk/src/errors.js";

describe("extractCustomErrorCode", () => {
  test("reads a numeric `code` off a thrown object", () => {
    expect(extractCustomErrorCode({ code: 6001 })).toBe(6001);
  });

  test("reads hex out of a simulation failure string", () => {
    expect(
      extractCustomErrorCode(
        "Transaction simulation failed: custom program error: 0x1771",
      ),
    ).toBe(6001);
  });

  test("returns undefined for non-program failures", () => {
    expect(extractCustomErrorCode(undefined)).toBeUndefined();
    expect(extractCustomErrorCode(new Error("boom"))).toBeUndefined();
    expect(extractCustomErrorCode({ message: "boom" })).toBeUndefined();
  });
});

describe("describeAegisError", () => {
  test("names every published program error exactly", () => {
    for (const [name, code] of Object.entries(AEGIS_ERROR_CODES)) {
      expect(describeAegisError({ code })).toBe(`${name} (${code})`);
    }
  });

  test("names anchor constraint codes", () => {
    expect(describeAegisError({ code: 2006 })).toBe("ConstraintSeeds (2006)");
    expect(describeAegisError({ code: 2001 })).toBe("ConstraintHasOne (2001)");
  });

  test("falls back to the message for unknown throwables", () => {
    expect(describeAegisError(new Error("network down"))).toBe("network down");
    expect(describeAegisError("raw string failure")).toBe("raw string failure");
  });
});

describe("ensureError", () => {
  test("passes Error instances through untouched", () => {
    const original = new Error("original");
    expect(ensureError(original)).toBe(original);
  });

  test("wraps non-errors without binding a magic variable name", () => {
    const wrapped = ensureError("string thrown");
    expect(wrapped).toBeInstanceOf(Error);
    expect(wrapped.message).toBe("string thrown");
  });
});

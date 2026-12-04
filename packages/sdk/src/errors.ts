/**
 * Error-code table shared with the program (`errors.rs`) and the contract
 * (`api-contract.json`). Names are matched exactly — never fuzzy-match.
 */

/** Program error codes (anchor `#[error_code]`, offset 6000). */
export const AEGIS_ERROR_CODES = {
  MathOverflow: 6000,
  StaleOracleRefused: 6001,
  WideConfidenceRefused: 6002,
  InvalidOraclePrice: 6003,
  OracleFeedMismatch: 6004,
  ProtocolHalted: 6005,
  ZeroAmount: 6006,
  InvalidStopLoss: 6007,
  InvalidParameter: 6008,
  DailyLossLimitExceeded: 6009,
  PositionNotActive: 6010,
  CastOverflow: 6011,
  AlreadyRevoked: 6012,
  Unauthorized: 6013,
  BinaryNotExpired: 6014,
  BinaryAlreadySettled: 6015,
  BinaryExpired: 6016,
} as const;

/** Anchor framework constraint codes the tests pin against. */
export const ANCHOR_CONSTRAINT_CODES = {
  ConstraintHasOne: 2001,
  ConstraintSigner: 2002,
  ConstraintOwner: 2004,
  ConstraintSeeds: 2006,
} as const;

/** Anchor framework account errors (fired by `Account::try_from`). */
export const ANCHOR_ACCOUNT_CODES = {
  AccountOwnedByWrongProgram: 3007,
} as const;

export type AegisErrorName = keyof typeof AEGIS_ERROR_CODES;

/** Reverse lookup: code → program error name (undefined for non-program codes). */
export function aegisErrorNameFromCode(code: number): AegisErrorName | undefined {
  const entry = Object.entries(AEGIS_ERROR_CODES).find(
    ([, value]) => value === code,
  );
  return entry?.[0] as AegisErrorName | undefined;
}

/**
 * Extract a custom program error number from a thrown Kit/Solana error or a
 * simulation failure string. Returns `undefined` when no custom code is
 * present (constraint errors, system errors, etc.).
 */
export function extractCustomErrorCode(thrown: unknown): number | undefined {
  if (typeof thrown === "object" && thrown !== null) {
    const candidate = thrown as { code?: unknown; context?: unknown };
    if (typeof candidate.code === "number") {
      return candidate.code;
    }
    // Kit wraps program errors under `context.cause`-style structures.
    if (typeof candidate.context === "object" && candidate.context !== null) {
      const context = candidate.context as { code?: unknown };
      if (typeof context.code === "number") {
        return context.code;
      }
    }
  }
  if (typeof thrown === "string") {
    const match = /custom program error: 0x([0-9a-fA-F]+)/.exec(thrown);
    if (match?.[1] !== undefined) {
      return Number.parseInt(match[1], 16);
    }
  }
  return undefined;
}

/**
 * Best-effort human name for any thrown error: program errors by exact
 * name, constraint codes by name, otherwise the original message.
 * Uses `ensureError`-style handling — never assumes the shape up front.
 */
export function describeAegisError(thrown: unknown): string {
  const code = extractCustomErrorCode(thrown);
  if (code !== undefined) {
    const programName = aegisErrorNameFromCode(code);
    if (programName !== undefined) {
      return `${programName} (${code})`;
    }
    const constraintEntry = Object.entries(ANCHOR_CONSTRAINT_CODES).find(
      ([, value]) => value === code,
    );
    if (constraintEntry !== undefined) {
      return `${constraintEntry[0]} (${code})`;
    }
    return `custom program error ${code}`;
  }
  if (thrown instanceof Error) {
    return thrown.message;
  }
  return String(thrown);
}

/** Guarded rethrow helper — never binds the error variable to `e`. */
export function ensureError(thrownObject: unknown): Error {
  if (thrownObject instanceof Error) {
    return thrownObject;
  }
  return new Error(String(thrownObject));
}

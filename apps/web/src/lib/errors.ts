import contract from "../../../../00_GOVERNANCE/api-contract.json";
export function ensureError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
export function readableError(value: unknown): string {
  const error = ensureError(value);
  const text = error.message;
  const code = /custom program error: 0x([0-9a-f]+)/i.exec(text);
  const named =
    code &&
    contract.errorCodes.program.find(
      (item) => item.number === parseInt(code[1], 16),
    );
  if (named) return `${named.name}: ${named.message}`;
  if (/reject|declin|cancel/i.test(text))
    return "Signature rejected. Nothing was submitted.";
  if (/insufficient/i.test(text))
    return "Insufficient SOL for transaction fees or account rent.";
  if (/blockhash|expired/i.test(text))
    return "Blockhash expired. Refresh and retry; no automatic signing.";
  if (/already.*init|already.*use/i.test(text))
    return "Account already initialized. Refresh the position counter.";
  return text;
}

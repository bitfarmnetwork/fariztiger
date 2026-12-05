export interface ReceiptProof {
  name: string;
  signature: string;
  slot: number;
  blockTimeUtc: string | null;
  expect: string;
  sourceObserved: string;
  sourceStatus: string;
  sourceLogs: Array<string>;
}
export interface ReceiptDocument {
  cluster: "devnet";
  programId: string;
  deploySignature: string | null;
  idlSha256: string;
  generatedAtUtc: string;
  proofs: Array<ReceiptProof>;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function resultLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (!record(value)) throw new Error("Invalid proof result");
  if (value.success === true || value.status === "success") return "success";
  if (value.success === false || value.status === "error") {
    if (
      typeof value.errorName !== "string" ||
      !Number.isInteger(value.errorCode)
    )
      throw new Error("Error proof requires an exact error name and code");
    return `error:${value.errorName} (${String(value.errorCode)})`;
  }
  throw new Error("Invalid proof result status");
}
export function receiptCandidates(
  value: unknown,
  programId: string,
): ReceiptDocument {
  if (
    !record(value) ||
    value.cluster !== "devnet" ||
    value.programId !== programId ||
    !Array.isArray(value.proofs)
  )
    throw new Error("Receipt program/cluster/schema mismatch");
  const seen = new Set<string>();
  const proofs: Array<ReceiptProof> = value.proofs.map((proof: unknown) => {
    if (
      !record(proof) ||
      typeof proof.name !== "string" ||
      typeof proof.signature !== "string"
    )
      throw new Error("Invalid proof schema");
    if (
      proof.signature &&
      !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(proof.signature)
    )
      throw new Error("Invalid receipt signature");
    if (proof.signature && seen.has(proof.signature))
      throw new Error("Duplicate receipt signature");
    if (proof.signature) seen.add(proof.signature);
    const observed = proof.observed;
    const sourceLogs =
      record(observed) && Array.isArray(observed.logs)
        ? observed.logs.filter(
            (line: unknown): line is string => typeof line === "string",
          )
        : [];
    return {
      name: proof.name,
      signature: proof.signature,
      slot: typeof proof.slot === "number" ? proof.slot : 0,
      blockTimeUtc:
        typeof proof.blockTimeUtc === "string" ? proof.blockTimeUtc : null,
      expect: resultLabel(proof.expect),
      sourceObserved:
        observed === undefined ? "pending" : resultLabel(observed),
      sourceStatus: typeof proof.status === "string" ? proof.status : "pending",
      sourceLogs,
    };
  });
  return {
    cluster: "devnet",
    programId,
    deploySignature:
      typeof value.deploySignature === "string" ? value.deploySignature : null,
    idlSha256: typeof value.idlSha256 === "string" ? value.idlSha256 : "",
    generatedAtUtc:
      typeof value.generatedAtUtc === "string" ? value.generatedAtUtc : "",
    proofs,
  };
}
export function matchesExpected(expected: string, observed: string): boolean {
  return expected === observed;
}

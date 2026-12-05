import type { GuardMandate } from "../packages/sdk/src/types";
import contract from "../00_GOVERNANCE/api-contract.json";
// Explicit math inputs only. Not an observed on-chain account.
export const testMandate: GuardMandate = {
  authority: contract.program.programId,
  paused: false,
  revoked: false,
  maxDailyLossBps: 1000,
  maxLeverage: 10,
  autoHedgeThresholdBps: 500,
  pythFeedIdHex: contract.constants.PYTH_SOL_USD_FEED_ID_HEX,
  maxPriceAgeSeconds: 60n,
  maxConfidenceBps: 100,
  positionCount: 0n,
  realizedLossBpsToday: 0n,
  dayIndex: 0n,
  bump: 254,
};

/** Editable hypothetical assumptions, never RPC data, deposits or execution authorization. */
export const SCENARIO_DEFAULTS = Object.freeze<{collateral:string;leverage:number;stopBps:number;slippageBps:number;feeBps:number;shockBps:number;entryWhenNoReference:string;hedgeThresholdBps:string}>({
  collateral: '1000',
  leverage: 5,
  stopBps: 350,
  slippageBps: 50,
  feeBps: 5,
  shockBps: -700,
  entryWhenNoReference: '100',
  hedgeThresholdBps: '750',
});

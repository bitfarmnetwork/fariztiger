"use client";
import { SCENARIO_DEFAULTS } from "../lib/scenario-defaults";
import { useState } from "react";
import type { GuardMandate, Side } from "../../../../packages/sdk/lib/types";
import { shockComparison, money, PRICE_SCALE } from "../risk";
export function ShockSimulatorPanel({
  shockBps,
  onShockChange,
  entry,
  collateral,
  leverage,
  side,
  stopBps,
  mandate,
  anchorSource,
}: {
  shockBps?: number;
  onShockChange?: (shock: number) => void;
  entry: bigint | null;
  collateral: bigint;
  leverage: number;
  side: Side;
  stopBps: number;
  mandate: GuardMandate | null;
  anchorSource?: string;
}) {
  const [localShock, setLocalShock] = useState(-700);
  const shock = shockBps ?? localShock;
  const setShock = onShockChange ?? setLocalShock;
  const [manualHedgeThreshold, setManualHedgeThreshold] = useState(SCENARIO_DEFAULTS.hedgeThresholdBps);
  const simulationPolicy =
    mandate ??
    (manualHedgeThreshold &&
    Number(manualHedgeThreshold) > 0 &&
    Number(manualHedgeThreshold) <= 10000
      ? {
          autoHedgeThresholdBps: Number(manualHedgeThreshold),
          maxLeverage: leverage,
          maxDailyLossBps: 10000,
          realizedLossBpsToday: 0n,
          maxPriceAgeSeconds: 0n,
          maxConfidenceBps: 0,
        }
      : null);
  let comparison: ReturnType<typeof shockComparison> | null = null;
  let error: string | null = null;
  try {
    if (entry && simulationPolicy && collateral > 0n)
      comparison = shockComparison({
        entry,
        collateral,
        leverage,
        side,
        stopBps,
        shockBps: shock,
        mandate: simulationPolicy,
      });
  } catch (thrown: unknown) {
    error = thrown instanceof Error ? thrown.message : String(thrown);
  }
  const protectionTriggered=Boolean(comparison && (comparison.result.breachesStop||comparison.result.breachesAutoHedge));
  const isProtected=Boolean(comparison && protectionTriggered && comparison.guardedRemaining>0n && comparison.guardedRemaining>comparison.unprotectedRemaining);
  const saved = comparison ? comparison.guardedRemaining - comparison.unprotectedRemaining : 0n;
  const presets = [-350, -700, -1200, 500];
  return (
    <section className="panel simulator" aria-labelledby="shock-heading">
      <div className="panel-title">
        <div>
          <span className="eyebrow">STRESS LAB</span>
          <h2 id="shock-heading">Feel the downside.</h2>
        </div>
        <span className="badge sim">SIM</span>
      </div>
      <p className="muted">Simulation: hypothetical prices, not a forecast.</p>
      {anchorSource && <p className="simulation-anchor">{anchorSource}</p>}
      {!mandate && (
        <label className="field">
          Auto-Hedge Trigger{" "}
          <span>bps adverse move · SIM ONLY</span>
          <input
            type="number"
            min="1"
            max="10000"
            value={manualHedgeThreshold}
            placeholder="Enter a trigger threshold"
            onChange={(event) => setManualHedgeThreshold(event.target.value)}
          />
        </label>
      )}
      <div className="shock-control">
        <label htmlFor="shock">Price shock</label>
        <strong>
          {shock > 0 ? "+" : ""}
          {(shock / 100).toFixed(1)}%
        </strong>
      </div>
      <input
        id="shock"
        aria-label="Price shock"
        type="range"
        min="-1500"
        max="1500"
        step="50"
        value={shock}
        onChange={(event) => setShock(Number(event.target.value))}
      />
      <div className="range-labels">
        <span>−15%</span>
        <span>0%</span>
        <span>+15%</span>
      </div>
      <div className="presets">
        {presets.map((preset) => (
          <button
            key={preset}
            aria-pressed={shock === preset}
            onClick={() => setShock(preset)}
          >
            {preset > 0 ? "+" : ""}
            {preset / 100}%
          </button>
        ))}
      </div>
      {comparison ? (
        <div className="comparison outcome-comparison" aria-label="Side-by-side simulated outcome comparison">
          <div className={`sim-card outcome-unprotected ${comparison.liquidated?"outcome-liquidated":""}`}>
            <span className="outcome-kicker">WITHOUT PROTECTION · SIM</span>
            <h4>Unprotected Perp</h4>
            <strong className="outcome-verdict">{comparison.liquidated?"LIQUIDATED":comparison.unprotectedPnl<0n?"EXPOSED":"IN PROFIT"}</strong>
            <h3 className="outcome-primary">{comparison.unprotectedPnl > 0n ? '+' : ''}{money(comparison.unprotectedPnl)}</h3>
            <p className="outcome-balance">{money(comparison.unprotectedRemaining)} remaining</p>
            <span className={comparison.liquidated ? "red" : "muted"}>
              {comparison.liquidated
                ? "LIQUIDATED (zero-equity model)"
                : "Remaining collateral"}
            </span>
            <dl>
              <dt>Price after shock</dt>
              <dd>{money(comparison.result.priceAfterScaled, PRICE_SCALE)}</dd>
              <dt>PnL</dt>
              <dd>{money(comparison.unprotectedPnl)}</dd>
              <dt>Stop-to-Liquidation Buffer</dt>
              <dd>{money(comparison.stopToLiquidationBuffer, PRICE_SCALE)}</dd>
            </dl>
          </div>
          <div className={`sim-card guarded outcome-guarded ${isProtected?"outcome-protected":""}`}>
            <span className="outcome-kicker">WITH AEGIS · SIM</span>
            <h4>Aegis Protected + Binary Hedge</h4>
            <strong className="outcome-verdict">{isProtected?"PROTECTED":protectionTriggered?"AT RISK":"NO TRIGGER"}</strong>
            <h3 className="outcome-primary">{saved > 0n ? '+' : ''}{money(saved)}</h3>
            <p className="outcome-saved-label">{saved >= 0n ? 'Modeled loss avoided' : 'Model equity difference'}</p>
            <p className="outcome-balance"><b>{money(comparison.guardedRemaining)}</b> remaining</p>
            <span className="teal">
              {comparison.result.recommendedAction.replaceAll("_", " ")}
            </span>
            <p className="outcome-model-note">Assumed stop fill · auto-hedge trigger is a record, not added payout.</p>
            <dl>
              <dt>Projected record loss</dt>
              <dd>{comparison.result.projectedLossBps / 100}%</dd>
              <dt>Stop crossed</dt>
              <dd>{comparison.result.breachesStop ? "Yes" : "No"}</dd>
              <dt>Auto-Hedge Trigger</dt>
              <dd>
                {comparison.result.breachesAutoHedge
                  ? "Reached"
                  : "Not reached"}
              </dd>
            </dl>
          </div>
        </div>
      ) : (
        <p className="scenario-validation" role="status">{error ?? "Enter positive collateral and an explicit scenario anchor to calculate. Reference data is never fabricated."}</p>
      )}
      <p className="footnote">
        Unprotected: linear leverage, zero-equity liquidation; no maintenance
        margin. Guarded: exact SDK risk-record rules, assumed stop-level fill. A
        hedge is a record, not a purchased payout. When no mandate is available,
        the auto-hedge trigger is an editable default assumption; daily/oracle bounds
        are not simulated. No capital-preservation guarantee.
      </p>
    </section>
  );
}

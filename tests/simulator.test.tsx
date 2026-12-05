import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ShockSimulatorPanel } from "../apps/web/src/components/ShockSimulatorPanel";
import { testMandate } from "./scenario-inputs";
import { decimal, PRICE_SCALE } from "../apps/web/src/risk";
afterEach(cleanup);
test("interactive presets recalculate liquidation and preserve SDK guard record semantics", () => {
  render(
    <ShockSimulatorPanel
      entry={100n * PRICE_SCALE}
      collateral={decimal("100")}
      leverage={10}
      side="long"
      stopBps={350}
      mandate={testMandate}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "-12%" }));
  expect(screen.getByText("LIQUIDATED (zero-equity model)")).toBeTruthy();
  expect(screen.getByText("$96.50")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+5%" }));
  expect(screen.queryByText("LIQUIDATED (zero-equity model)")).toBeNull();
  expect(
    screen.getByText("Simulation: hypothetical prices, not a forecast."),
  ).toBeTruthy();
});
test("missing data shows designed empty state, not a fabricated price", () => {
  render(
    <ShockSimulatorPanel
      entry={null}
      collateral={0n}
      leverage={10}
      side="long"
      stopBps={350}
      mandate={null}
    />,
  );
  expect(screen.getByText(/Enter positive collateral and an explicit scenario anchor/)).toBeTruthy();
  expect(screen.getByRole("slider", { name: "Price shock" })).toBeTruthy();
});
test("explicit user-entered hypothetical trigger works even when on-chain policy is unavailable", () => {
  render(
    <ShockSimulatorPanel
      entry={100n * PRICE_SCALE}
      collateral={decimal("100")}
      leverage={10}
      side="long"
      stopBps={350}
      mandate={null}
    />,
  );
  fireEvent.change(
    screen.getByRole("spinbutton", {
      name: /Auto-Hedge Trigger/,
    }),
    { target: { value: "500" } },
  );
  expect(screen.getByText("$96.50")).toBeTruthy();
});

test('comparison verdicts are conditional simulations, never a blanket protection or liquidation claim',()=>{
 render(<ShockSimulatorPanel entry={100n*PRICE_SCALE} collateral={decimal('100')} leverage={10} side="long" stopBps={350} mandate={testMandate}/>);
 expect(screen.getByRole('heading',{name:'Unprotected Perp'})).toBeTruthy();expect(screen.getByRole('heading',{name:'Aegis Protected + Binary Hedge'})).toBeTruthy();
 expect(screen.queryByText('LIQUIDATED')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'-12%'}));expect(screen.getByText('LIQUIDATED')).toBeTruthy();expect(screen.getByText('PROTECTED')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'+5%'}));expect(screen.queryByText('LIQUIDATED')).toBeNull();expect(screen.queryByText('PROTECTED')).toBeNull();expect(screen.getByText('NO TRIGGER')).toBeTruthy();
});


test('five-times defaults compute honest savings and cannot show liquidation within the fifteen-percent shock range',()=>{
 render(<ShockSimulatorPanel entry={100n*PRICE_SCALE} collateral={decimal('1000')} leverage={5} side="long" stopBps={350} mandate={null}/>);
 expect(screen.getAllByText('-$350.00')[0]).toBeTruthy();expect(screen.getByText('+$315.00')).toBeTruthy();
 fireEvent.change(screen.getByRole('slider',{name:'Price shock'}),{target:{value:'-1500'}});
 expect(screen.getAllByText('-$750.00')[0]).toBeTruthy();expect(screen.getByText('+$715.00')).toBeTruthy();
 expect(screen.queryByText('LIQUIDATED')).toBeNull();
});


test('stop-to-liquidation buffer is measured from the stop, not from the shocked market price',async()=>{
 const {shockComparison}=await import('../apps/web/src/risk');
 const comparison=shockComparison({entry:100n*PRICE_SCALE,collateral:decimal('1000'),leverage:5,side:'long',stopBps:350,shockBps:-700,mandate:testMandate});
 expect(comparison.stopToLiquidationBuffer).toBe(16500000000n);
 expect(comparison.stopToLiquidationBuffer).not.toBe(comparison.distanceToLiquidation);
});

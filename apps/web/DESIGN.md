# AEGIS / Claymo-Glass design system

## Surface and intent

**Mode: Operate.** A single-route Solana Devnet risk console for reviewing hypothetical downside and explicitly signing supported protocol actions. Preserve the existing chart-left / ticket-right layout, compact ticker, positions and receipt drawer. User-pinned identity: twilight-indigo with an optional soft studio theme, sculpted clay surfaces and frosted overlays; do not replace it with a marketing page.

## Typography

- **Space Grotesk**, locally hosted variable font: display, section headings, readable body, labels and controls. Heading weight600; distinct role scale rather than bold on every block. Headings balance, paragraphs wrap prettily; long prose stays within75ch.
- **JetBrains Mono**, locally hosted variable font: prices, PnL, amounts, table data, signatures, connected addresses and other measurements. Tabular lining numerals; no change to base58 case. Numeric weight500 for primary chart/outcomes.
- **100% zoom readability is a release gate.** Body/form text16px; explanatory/disclosure text15px; secondary labels at least14px on desktop and mobile. No6–11px captions or mobile font shrinking. Reflow the layout instead. No remote CDN dependency; preload plus `font-display:swap`; both OFL licenses included.

## Spacing, material and state

-24px card padding,20px desktop /16px mobile section gaps. Existing24–28px sculpted panel radii are intentional user direction. Depressed controls, subtle offset blurred shadows, full rounded outlines and specular rim lighting. No extra entrance animation.
- Primary actions use existing semantic mint/coral/cyan/amber accents. Every control remains at least44px high/wide. Focus ring2px with4px offset. Carets, selection and scrollbars use the theme.
- Hover lift1px; active press2px / scale.985. `180ms cubic-bezier(0.22,1,0.36,1)` for transform, shadow and colors. Reduced motion removes transitions and transforms.
- Unknown/error/disabled/replay states never impersonate success. Mainnet reference freshness never authorizes Devnet settlement. Owner close is oracle-independent when signer/account eligibility holds.

## Token artwork

Inline checked-in vector marks for SOL, BTC, ETH and USDC, including a unique multi-stop gradient per Solana instance. Matching `/tokens/*.svg` files are included. No glyph boxes, icon fonts or network-loaded SVG markup. Source/license and modifications are recorded in `verification/polish/token-provenance.json`. USDC next to the ticket is a quote-model cue, not a USDC deposit or live USDC feed.

## Price and shock chart

- Main approximately80% price pane: only current-session Pyth observations, actual timestamp spacing, integer fixed-point prices, monotone cubic visual interpolation through observed points, subtle fill. The spline cannot introduce local price extrema. No seeded wave and no synthetic candle history.
- Candlestick toggle:20-second OHLC buckets with at least2 real observed ticks. Missing history remains a collection state, not an invented candle.
- Right approximately20% scenario pane: shaded/dashed shock zone, default−7.0%, controlled by the shared−15%…+15% slider; entry, Protected floor/ceiling, hedge trigger and liquidation model level pills on its Y-axis. Shock is never spliced into the market series.
- **Independent Y scales are explicit.** This preserves real intraminute movement without flattening it against a large hypothetical shock. No continuity is implied across the divider. Market pane has its own auto-scale; scenario levels share the scenario scale. All axes and scenario annotations use unscaled HTML, not SVG text. At narrow widths the full protective values remain in14–16px HTML keys and a price-range/timestamp row; no tiny axis tags are substituted.

## Outcome comparison

Coral unprotected vs emerald/cyan guarded cards remain side by side, including375px. Liquidation and protection verdicts are computed, never static claims: LIQUIDATED only at/below modeled zero equity; PROTECTED only when a protective threshold is crossed and the existing record model retains more positive equity than the unprotected model. Favorable shocks show no protection trigger. Stops assume fills; the legacy hedge trigger is a record, not added profit or an insured payout. Standalone funded binaries have separate stake-only economics and are never added to the model as invented profit.

## Craft provenance and verification

`pbakaus/impeccable` was installed in the workspace using the skills CLI, and its polish/typeset/craft references reviewed. Applicable design craft was applied manually while preserving this pinned identity and project safety rules. The downloaded skill's helper binaries, browser scripts and automated detector were not executed. Use the authorized Arena browser tool for visual QA. Current evidence lives in `verification/polish/`; historical checks do not stand in for current checks. This is not a full accessibility/security audit or signed-user-wallet E2E approval.

## Readability correction after user screenshot feedback

The previous miniaturized labels were not acceptable; prior touch-target/build checks did not establish readability. `readability.css` loads last; old stylesheet font declarations below14px were removed, not just concealed by zoom. At desktop the risk ticket has380–400px; below1150px it stacks instead of squeezing text. Mobile tickers and chart keys reflow vertically. Reading surfaces are opaque. The SVG now draws geometry only; axes, collection states, timestamps and scenario values render as HTML at an unscaled14px minimum. Current evidence: `verification/readability/`. No full a11y audit or PNG export claimed.

## Terminology and compact-ticket lock

Current truth source is `verification/layout-lock/`. Primary rail is420px desktop and begins alongside title/ticker, so the CTA fits within1280×813 at normal zoom. Main editable assumptions use two-column rows, identical caption tracks; critical max loss and consent precede the action. Detailed costs/assumptions are below it in an accessible native disclosure. Minimum rendered text remains14px (stricter than13/12px requested floors); section/card titles16–18px bold. Axis/key badges14px bold tabular monospace; secondary text#CBD5E1 on twilight surfaces.

Standard labels: Stop-Loss Distance, Protected Floor Price / Protected Ceiling Price, Stop-to-Liquidation Buffer, Auto-Hedge Trigger. The buffer is stop-to-liquidation price distance, not distance from a shocked market price. Populated defaults and explicit no-feed scenario assumptions prevent blank comparison cards without fabricating reference quotes. `$315 modeled loss avoided` at default5×/−7% is computed; it is not a funded-hedge payout. Prior unconditional requested liquidation/savings examples are not represented as facts.

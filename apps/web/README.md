# AEGIS-PERP / Protocol v1.0.1 console

Twilight-indigo / studio clay-and-glass frontend, ready for **Devnet integration handoff**, not a mainnet trading venue or security-audit approval. No mock runtime prices, signatures, history or balances.

## Run and verify

Node 24 and npm; `@types/node:^22` remains in the manifest.

```sh
npm ci
npm run sdk:build
npm run typecheck        # tsc --noEmit
npm test
npm run integrity
npm run build           # next build apps/web
npm run start -- --port 3000
```

Servers bind `0.0.0.0`. Public Devnet RPC/program/cluster configuration is supplied in `apps/web/.env.production` and `.env.development`. Use `.env.local` for local overrides; never put credentials in public environment variables. The browser uses relative API URLs. No wallet keys are supplied or required to view the console.

## Protocol v1.0.1

The new Dropbox archive was downloaded and SHA256-verified. The byte-identical v1.0.1 contract, 26-receipt document, public Codama SDK, IDL, Rust source and supplied SBF replaced their v1.0.0 counterparts. See `verification/v101/provenance.json` for input hashes.

- **Owner emergency close:** SDK `getEmergencyClosePositionInstructionAsync`, canonical mandate/position PDAs, owner signature; three accounts and no oracle. Works while paused/revoked or stale. It removes the program risk record and returns its rent. **It does not close an external perpetual trade.** Select one of your owner-filtered records, review native costs, then confirm in the wallet.
- **Buy Yes/No:** Event hedge mode exposes a separate funded SOL escrow form. Enter the SOL/USD target, SOL stake, local expiry (30 seconds to 30 days ahead), unused owner-scoped u64 binary ID, and loss/lock acknowledgment. Uses `findBinaryHedgePda` and the generated open builder. No mandate or oracle is required to open. The earlier premium scenario remains clearly hypothetical and is not an executable quote.
- **Settlement:** Read an existing hedge using its owner-scoped ID. After expiry, the generated settle instruction uses the canonical mandate and an independently discovered, subsequently revalidated **Devnet** Pyth PriceUpdateV2. Owner, account discriminator, Full verification, exact pinned SOL feed, publish time, positive price and confidence are checked. Hard bounds come from the supplied Rust: age ≤3600 seconds, confidence ≤100bps. Missing, future, stale, malformed or wide data disables settlement; program simulation also refuses before the wallet prompt. Mandate halt/revocation does not block these standalone actions.
- **Economics:** Yes wins when the settlement price ≥ target; No wins below target. The price is the valid observation used when settling after expiry, **not a historical price fixed at expiry**. A win returns the stake only, with no extra profit. A loss transfers the whole stake to the mandate. Network fees and account rent are additional; settlement does not reclaim binary rent. There is no early withdrawal; failed oracle settlement leaves the stake locked until settlement can succeed. Do not describe this as a profitable binary market, insurance, or capital guarantee.
- The upstream contract's old global non-custodial prose conflicts with its new escrow instructions. The UI follows the actual v1.0.1 Rust and instruction-specific docs and discloses SOL custody explicitly. The original contract is preserved unchanged for provenance.
- Review/confirm includes actual RPC fee/rent estimates; unsigned simulation runs before signing. Wallet Standard and the existing v1 transaction-capability gate are retained. No connected-user wallet transaction was signed during this task.

## Price and design boundaries

The compact SOL/BTC/ETH ticker uses the supplied **Mainnet reference** PriceUpdateV2 accounts, validating receiver owner, discriminator, full verification, feed identity, integer fields, age and confidence. `/api/pyth` and `/api/pyth/stream` use direct Mainnet RPC with five-second polling over SSE, not an advertised Pyth WebSocket. There is no fake fallback when RPC is unavailable. Original publish ages remain visible.

Mainnet observations **never authorize Devnet settlement**. `/api/binary` queries the configured Devnet RPC independently, even if an address happens to be the same on both chains. Normal mandate-guarded record opening remains disabled by the reference-only execution gate and the currently revoked mandate. This is intentional; emergency close and standalone binary actions have separate gates and do not depend on Mainnet reference freshness.

The 24–28px sculpted clay surfaces, twilight/studio themes, tactile Long/Short/Yes/No controls, recessed Global Halt, glass protection chart and receipt drawer are preserved. Charts contain only real observations collected in the current session; OHLC requires actual ticks. Protective bands, zero-equity lines and the shared ±15% shock/payoff comparisons are labeled hypothetical simulations, not guaranteed external fills or funded binary returns.

Global Halt is an authority-only **permanent mandate revoke**, not close-all and not a withdrawal. The frontend does not unpause or undo a revoked mandate.

## Validation and evidence

- Root `tsc --noEmit`, **87 Vitest tests across 13 files, zero skips**, local integrity scan, SDK compilation and Next production build passed. `verification/layout-lock/final-validation.log` is current evidence.
- Fourteen tests execute the supplied real SBF, including 10 existing math/parity scenarios and the new lifecycle: emergency close after revocation with exact rent return; funded open; exact early/stale/wrong-feed refusal codes; unchanged escrow on failure; stake-only win; loss forfeiture; already-settled refusal. Emulator fixture accounts exist only inside tests.
- **26/26 historical receipts independently verified on Devnet**, including 10 expected refusal transactions. `verification/polish/receipts-rpc.json` records the latest RPC check. The drawer links every case-preserved signature to Solscan Devnet and distinguishes supplied observations from independent checks.
- A genuine Devnet settlement oracle was discovered with `FRESH` status; `verification/v101/binary-oracle.json` is an observation at its recorded time, not a promise of perpetual freshness.
- Browser-tool/DevTools responsive verification at **1440px and 375px**, no horizontal overflow and no visible buttons below 44px. Funded form and disconnected-wallet refusal inspected. See `verification/v101/browser-qa.json`. The permitted **clean browser verification fallback** is used: the browser interface provides live views but no persisted PNG export; no PNG screenshots or Playwright execution are claimed. The browser spec remains available for the downstream runner.

## Release scope and exclusions

`releaseReady:true` in the accompanying sentinel means the requested **Tray2 v1.0.1 Devnet frontend integration handoff**, with the explicitly allowed browser-verification fallback. It does not attest mainnet readiness, a full accessibility/security audit, the unavailable Tray3 `vercel-gate.mjs`, an independently compared deployed ProgramData hash, or user-wallet-signed end-to-end coverage. Those remain downstream gates, not silently asserted successes.

Public SDK/IDL/Rust/SBF are included. Deployment keypairs, private keys, credential overrides, dependency folders and build caches are excluded. Evidence in `verification/clay/` and older folders is historical and does not override current `verification/v101/` evidence. See `HANDOFF.md` for the operational summary.

### Bounded oracle reads
The initial Devnet discovery identified `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`. Unbounded receiver scans caused a preview memory failure during QA and were removed. Runtime now validates only bounded candidate keys via Devnet `getMultipleAccounts` (maximum16), never a cluster-wide scan. Set server-only `DEVNET_PYTH_SOL_ACCOUNTS` to a comma-separated list of candidate addresses if operators rotate accounts. Every candidate still passes owner/layout/feed/freshness/confidence checks; a configured key is not trusted data. Stale/missing candidates disable settlement rather than searching indefinitely or substituting Mainnet data.

## Impeccable visual refresh

Installed `pbakaus/impeccable` with the requested skills CLI (noninteractive follow-up); reviewed and manually applied its typography/polish/craft guidance. Existing user-directed clay/glass identity remains. See `DESIGN.md` and `verification/polish/impeccable-application.json`.

- Self-hosted Space Grotesk + JetBrains Mono variable fonts, OFL licenses, tabular numeric/address roles and preloads.
- Inline CC0 spothq SOL/BTC/ETH/USDC vectors; gradient Solana modification and per-instance SVG IDs. Provenance is bundled; these are not represented as officially endorsed assets.
- Monotone real-session curve or actual20-second OHLC buckets; missing candle history stays a collection state. Independent80% market /20% simulated scenario panes preserve real movement without implying price continuity.
- Scenario ENTRY / EMBER GUARD FLOOR (or short ceiling) / LIQUIDATION pills, ±15% shock, conditional coral/emerald verdicts. Hedge records are not invented payout.
-24px card padding,16–20px gaps,180ms tactile physics, focus and reduced-motion handling.
- Current browser evidence: `verification/polish/browser-qa.json`. Final responsive metrics at400/726px show no overflow or buttons below44px;1280px interaction recheck confirms mode-aware OHLC copy. Earlier1440/375 verification remains historical. No archived PNGs claimed.

## Readability correction — supersedes miniature Impeccable styling

User screenshot feedback correctly identified unreadable miniature text. Body/forms are now16px, disclosures15px, all secondary labels at least14px, including mobile. Both legacy stylesheets no longer declare fonts below14px. `readability.css` loads last, removes low-contrast reading surfaces and gives text room to reflow instead of shrinking it. The chart contains no SVG text: axes, scenario pills, collection notices, price range, timestamps and level keys are unscaled HTML. Mobile ticker cards stack, ticket stacks below1150px, buttons remain at least44px. All protocol math, transaction instructions and data boundaries are unchanged.

Current gates:87tests/13files,zero skips; SDK/typecheck/integrity/Next production build. Current browser evidence is `verification/readability/browser-qa.json`:100%zoom, measured375px and1440px (plus1280 desktop window), minimum14px visible text, zero undersized buttons and no horizontal overflow; funded form and26proof drawer inspected. Browser spec now explicitly checks text size, not only button size. No Playwright execution or persistent PNG export is claimed. Prior polish/v101 evidence remains historical.

## Current: terminology / populated-default / layout lock

UI uses Stop-Loss Distance (bps), Protected Floor Price (Protected Ceiling Price for shorts), Stop-to-Liquidation Buffer and Auto-Hedge Trigger. Comparison title is Aegis Protected + Binary Hedge. SDK/IDL/contract instruction names and math remain unchanged.

The ticket starts at1,000USDC quote-model collateral,5×,350bps stop,50bps slippage and5bps fee/leg. These are editable hypothetical assumptions, not a deposit or trade. Pyth observations supply the scenario anchor when available; before any feed exists, an explicitly labeled editable$100 scenario assumption enables calculation, never ticker/observed-history fabrication or execution authorization. Missing mandate uses a labeled editable750bps auto-hedge assumption, not a synthetic on-chain mandate.

At−7% default shock: unprotected PnL−$350/equity$650; protected **risk-record** equity$965; modeled loss avoided+$315. Max loss$1,030 excluding native fees/rent. Five-times leverage cannot liquidate within±15% under this zero-equity model; no fake−$1,000/+$680 headings are hard-coded. Savings are a model comparison, not funded binary profit. Non-cent fee totals retain six-decimal precision.

Two-column inputs, aligned caption tracks, compact Max Loss Summary and consent/action block. Extended cost breakdown and scenario inputs remain below the CTA in a disclosure; actual funded escrow disclosures and emergency close remain intact. Above-fold desktop check at1280×813: CTA bottom790px;1440×900 same-layout check bottom791px. Mobile375px reflows without overflow, still14px minimum text; mobile action remains after chart/lab, not falsely claimed above the initial phone fold. Body/helper contrast#E2E8F0/#CBD5E1; chart badges14px bold tabular monospace.

Current gates:87tests/13files/zero skips,SDK compile,`npx tsc --noEmit`,integrity andNext build. Evidence:`verification/layout-lock/`. No Playwright run/archived PNG, signed-wallet E2E, full a11y/security audit or deployed ProgramData-hash claim.

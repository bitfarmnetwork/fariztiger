# Tray2 → Tray3 / v1.0.1 Devnet handoff

## Outcome

The requested v1.0.1 integration is complete and ready for Devnet frontend handoff, using the user's allowed clean browser-verification fallback instead of archived Playwright PNGs. `releaseReady:true` is scoped to this handoff, not mainnet/audit approval.

## Implemented

- Verified and replaced contract, 26-receipt document, SDK source/generated library, IDL, public Rust and supplied SBF from the new archive. Input hashes in `verification/v101/provenance.json`.
- SDK emergency-close builder, owner-filtered position selection and review/confirm flow. No oracle dependency; usable while stale, paused or revoked. Closes a risk record, not an external trade.
- SDK binary open/settle builders and `findBinaryHedgePda`, explicit target/expiry/stake/ID inputs, real on-chain account decoding and bounded Devnet oracle-candidate validation. Settlement fails closed. Review/confirm uses real fee/rent estimates and simulation before signing.
- Custody/risk disclosures match actual Rust: escrowed SOL, stake-only refund on a win, full stake forfeiture on a loss, no early withdrawal, failed settlement locks funds, binary rent remains. Settlement uses price at settlement after expiry, not historical expiry price.
- 26/26 receipts RPC-verified, including 10 expected refusals; all Solscan Devnet links in the drawer. No new user wallet transaction was signed.
- Existing clay/glass themes, ticker, reference-only price boundary, real session charts and ±15% hypothetical shock comparisons retained.

## Gates passed

`npm run typecheck` (`tsc --noEmit`); 87 Vitest tests / 13 files / zero skips; local integrity; SDK compile; Next production build. Real-SBF coverage includes the new owner close + funded binary lifecycle, exact refusal codes and balance transfers. Latest log: `verification/layout-lock/final-validation.log`.

Browser QA at1440/375: no horizontal overflow, no visible undersized buttons; funded form/disconnected-wallet gates inspected. Current evidence: `verification/v101/browser-qa.json`. Browser live images are not archived screenshot files. No Playwright run or PNG upload is represented as complete.

## Intentional limits and downstream checks

1. No external perpetual execution or profit-paying event market. Normal guarded-open path remains disabled by the reference-only gate and revoked mandate; standalone open/settle and emergency close are independent.
2. Mainnet ticker accounts never substitute for Devnet oracle accounts. Same public key on two clusters does not imply shared data; `/api/binary` explicitly queries Devnet.
3. Full signed-wallet E2E, full a11y/security audit, deployed ProgramData hash comparison and upstream Tray3 `vercel-gate.mjs` have not run. The sentinel must retain these exclusions.
4. Root contract's legacy non-custodial truth-boundary paragraph is stale for funded binaries. Do not repeat it over the actual Rust or specific instruction semantics.
5. Public RPC is rate-limited. Receipt replay is serially paced and cached; current oracle availability is not guaranteed. Runtime errors remain fail-closed and never synthesize observations.
6. For repeatable downstream PNG capture, run `npm run test:browser` in an authorized Playwright-capable runner. Target screenshot filenames are in the included browser spec.

## Delivery

The source bundle and external `tray2.complete.json` are dual-delivered to Drive folder `1J3CUhs4dD9liCMqG1QB9dLySR660vK91` and Dropbox `/Hackathon_Backup/tray2/`. External sentinel records the final bundle hash and confirmed delivery metadata. Private deployment artifacts and dependency/build/cache folders must remain excluded.

### Bounded oracle reads
The initial Devnet discovery identified `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`. Unbounded receiver scans caused a preview memory failure during QA and were removed. Runtime now validates only bounded candidate keys via Devnet `getMultipleAccounts` (maximum16), never a cluster-wide scan. Set server-only `DEVNET_PYTH_SOL_ACCOUNTS` to a comma-separated list of candidate addresses if operators rotate accounts. Every candidate still passes owner/layout/feed/freshness/confidence checks; a configured key is not trusted data. Stale/missing candidates disable settlement rather than searching indefinitely or substituting Mainnet data.

## Final Impeccable refresh

Read `DESIGN.md` for typography, token provenance, honest chart/scenario semantics and180ms interaction specifications. Impeccable is installed workspace-only; its third-party executables are excluded from the release. Lock/application/install evidence is included. Source/SDK/contract/SBF/26receipts remain pinned to v1.0.1; remote upstream content hashes rechecked unchanged (`verification/polish/upstream-recheck.json`).

Current full gates:87/87tests,13files,zero skips;14realSBFtests; SDK/typecheck/integrity/productionbuild passed. Current API observations are in `verification/polish/`. Responsive metrics at400/726px show no horizontal overflow and zero undersized buttons;1280px final interaction recheck confirms candle toggle and accurate OHLC collection state.375/1440 results remain historical evidence, not a new final-build assertion. Screenshot fallback remains in force; no PNGs are bundled or uploaded. No new signed-wallet E2E, security/a11y audit or deployed ProgramData hash claim.

## Readability correction — supersedes miniature Impeccable styling

User screenshot feedback correctly identified unreadable miniature text. Body/forms are now16px, disclosures15px, all secondary labels at least14px, including mobile. Both legacy stylesheets no longer declare fonts below14px. `readability.css` loads last, removes low-contrast reading surfaces and gives text room to reflow instead of shrinking it. The chart contains no SVG text: axes, scenario pills, collection notices, price range, timestamps and level keys are unscaled HTML. Mobile ticker cards stack, ticket stacks below1150px, buttons remain at least44px. All protocol math, transaction instructions and data boundaries are unchanged.

Current gates:87tests/13files,zero skips; SDK/typecheck/integrity/Next production build. Current browser evidence is `verification/readability/browser-qa.json`:100%zoom, measured375px and1440px (plus1280 desktop window), minimum14px visible text, zero undersized buttons and no horizontal overflow; funded form and26proof drawer inspected. Browser spec now explicitly checks text size, not only button size. No Playwright execution or persistent PNG export is claimed. Prior polish/v101 evidence remains historical.

## Current: terminology / populated-default / layout lock

UI uses Stop-Loss Distance (bps), Protected Floor Price (Protected Ceiling Price for shorts), Stop-to-Liquidation Buffer and Auto-Hedge Trigger. Comparison title is Aegis Protected + Binary Hedge. SDK/IDL/contract instruction names and math remain unchanged.

The ticket starts at1,000USDC quote-model collateral,5×,350bps stop,50bps slippage and5bps fee/leg. These are editable hypothetical assumptions, not a deposit or trade. Pyth observations supply the scenario anchor when available; before any feed exists, an explicitly labeled editable$100 scenario assumption enables calculation, never ticker/observed-history fabrication or execution authorization. Missing mandate uses a labeled editable750bps auto-hedge assumption, not a synthetic on-chain mandate.

At−7% default shock: unprotected PnL−$350/equity$650; protected **risk-record** equity$965; modeled loss avoided+$315. Max loss$1,030 excluding native fees/rent. Five-times leverage cannot liquidate within±15% under this zero-equity model; no fake−$1,000/+$680 headings are hard-coded. Savings are a model comparison, not funded binary profit. Non-cent fee totals retain six-decimal precision.

Two-column inputs, aligned caption tracks, compact Max Loss Summary and consent/action block. Extended cost breakdown and scenario inputs remain below the CTA in a disclosure; actual funded escrow disclosures and emergency close remain intact. Above-fold desktop check at1280×813: CTA bottom790px;1440×900 same-layout check bottom791px. Mobile375px reflows without overflow, still14px minimum text; mobile action remains after chart/lab, not falsely claimed above the initial phone fold. Body/helper contrast#E2E8F0/#CBD5E1; chart badges14px bold tabular monospace.

Current gates:87tests/13files/zero skips,SDK compile,`npx tsc --noEmit`,integrity andNext build. Evidence:`verification/layout-lock/`. No Playwright run/archived PNG, signed-wallet E2E, full a11y/security audit or deployed ProgramData-hash claim.

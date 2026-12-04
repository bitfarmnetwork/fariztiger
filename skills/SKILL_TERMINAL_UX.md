---
name: skill-terminal-ux
version: 1.0.0
tray: 2
audience: Tray 2 (Trading terminal frontend: Next.js + @solana/kit + wallet + risk UX)
status: MANDATORY
upstream: solana-foundation/solana-dev-skill v2.9.0 (references/frontend.md, kit/react.md, transactions-v1.md)
sources:
  - Review/skills/dribbble-frontend/SKILL.md (Drive 1lCo5JVra_Kl5NHahHqBxq0UavYkqLdjp)
  - Review/skills/judge-skill/briefs/round1-frontend.md (Drive 1-QVeWNS2nG5V3-XGobHOyexwaZrFLmmT)
  - Review/skills/chatgpt-assets/SKILL.md, Review/skills/3d-illustrations/SKILL.md (art rules only)
  - Review/to audit.txt (TypeScript rules)
---

# SKILL_TERMINAL_UX (Tray 2)

The terminal shows **only what is true right now**. If it can't prove a number, it says so.
Guiding principle: **Real failure > fake success.** The keywords MUST, MUST NOT and SHOULD carry their usual force.

---

## 0. Stack (verified 2026-12-04)

| Need | Use | Pin |
|---|---|---|
| App | Next.js App Router, TypeScript strict | next 16.x |
| Solana client | `@solana/kit` plugin client, `createClient().use(walletSigner(..)).use(solanaRpc({ rpcUrl, transactionConfig: { version: 1 } }))` | kit 8.x |
| Wallet | `@solana/kit-plugin-wallet` (`walletSigner`, Wallet Standard discovery) + hooks from `@solana/kit-plugin-wallet/react` | ≥ 0.20 (0.23.0 latest) |
| React bindings | `@solana/react` 8: `ClientProvider`, typed `useClient<AppClient>()`, `useSendTransaction`, data hooks | 8.x |
| Program client | the Codama-generated client that Tray 1 publishes. Never hand-encode instructions | — |
| Live price | Pyth Hermes (`@pythnetwork/hermes-client`) streaming the **same feed ID** the program pins in its config PDA | 3.x |
| Tests | vitest (+ Testing Library for components). Playwright for 1440/375 screenshots | vitest 5.x |

Banned:
- `@solana/wallet-adapter-*`;
- `@solana/client` / `@solana/react-hooks` (framework-kit);
- the legacy Wallet Standard hooks in `@solana/react` (being deprecated);
- web3.js v1;
- `bs58`;
- yarn.

## 1. Wallet connection (Wallet Standard)

- One client for the whole app, in `app/providers.tsx`, wrapped in `ClientProvider`. Export `type AppClient = Awaited<typeof client>`.
- Use the hooks `useWallets`, `useConnectedWallet`, `useWalletStatus`, `useConnect`, `useDisconnect`, plus `WalletReadyGate` while wallet discovery warms up.
- **Transaction v1 gate:**
  - Before sending from the v1 client, check `connected.supportedTransactionVersions.has(1)`.
  - If it's false, either use a parallel `version: 0` client (only if every flow fits in v0 size limits), or show "Your wallet can't sign v1 transactions yet. Update it."
  - **MUST NOT** silently fail.
- Show the connected address truncated as `AbCd…WxYz` (base58, **case kept exactly**), with a copy-full-address button. **MUST NOT** change the case of an address or signature, anywhere.
- Validate every pasted or URL-param address with `isAddress()` before use. On failure, show an inline error.
- Keys: the app never asks for a seed phrase or private key, never stores keys, and never auto-signs.

## 2. Pre-Trade Max-Loss Disclosure (before the click, not after)

The trade ticket **always** shows the following above the submit button, recomputed live as the inputs change:

| Field | Rule |
|---|---|
| **Max loss** (in quote units **and** % of collateral) | The worst case the protocol can take from the user on this trade: full collateral at liquidation, plus fees, plus the slippage bound. Never a "typical" loss. |
| Liquidation price | The same formula as the program. |
| Fees | Open fee, close fee, transaction fee estimate (lamports → SOL). |
| Slippage bound | The user-set value, sent onchain as the instruction's limit. |
| Oracle price used + its age | From §4. |
| Cluster | `Devnet` / `Localnet` badge, always visible. |

- **Single source of math:** the risk math lives in **one** pure TS module (`src/risk/`). It mirrors the program's checked-integer formulas, and uses bigint and fixed-point. **No floats** for money.
  - A **parity test** runs the same inputs through `src/risk/` and through the program (LiteSVM/Surfpool simulate via the Codama client), and asserts equality.
  - Parity drift fails the gate.
- The submit button stays **disabled** until:
  - the max loss is computed;
  - the oracle is fresh (§4);
  - the wallet is connected and supports the needed tx version;
  - the user has ticked "I understand I can lose up to <MAX LOSS>". This re-arms on every change to size, leverage or side.
- Simulate before sending. If simulation fails, show the decoded program error by name (`StaleOracleRefused`, `WideConfidenceRefused`, `MathOverflow`, …) and **don't** open the wallet.

## 3. Interactive Shock Simulator

- A panel (or sheet on mobile) with a slider of **−50% … +50%** price shock, plus preset buttons (−20%, −10%, −5%, +5%, +10%, +20%). It shows, for the current ticket and for each open position:
  - PnL after the shock;
  - remaining collateral;
  - distance to liquidation;
  - a **"LIQUIDATED"** state when the shock crosses the liquidation price.
- It uses the **same `src/risk/` module** as §2. A vitest property test sweeps the shocks and asserts:
  - monotonicity (a bigger adverse shock never means a smaller loss);
  - the liquidation boundary is consistent with the liquidation price.
- It is labelled **"Simulation: hypothetical prices, not a forecast."** A simulated value is never styled like a live value: dashed outline plus a "SIM" badge.

## 4. Live Pyth feed + fail-closed stale banner

- Stream the price from Hermes for the feed ID read from the program's config PDA (one source of truth), never a hardcoded copy.
- Read `max_price_age_seconds` and `max_confidence_bps` **from the same config PDA**, so the UI and the program refuse at the same threshold.
- **Stale** (now − publish_time > max age), **wide** (conf/price > max bps), **disconnected** or **unknown**:
  - a full-width red banner: "Oracle stale: trading paused. Last price HH:MM:SS UTC (Ns ago)" / "Oracle confidence too wide";
  - the trade submit is disabled. Close/reduce stay available only where the program allows them (Tray 1 §2.5);
  - the price shows as a greyed last value, struck through, with its age. **Never** as a live number.
- The banner fails closed:
  - it starts in the "unknown → disabled" state at load;
  - it clears only after the first fresh update;
  - it re-arms if updates stop, using a client watchdog timer at the max age.
- Show the price with its confidence (`$X ± $c`), age in seconds, and source "Pyth".

## 5. One-tap Kill Switch

- A persistent, high-contrast **"Close all"** button, reachable in one tap from every route (header on desktop, sticky bottom bar at 375 px). It is 44×44 px or larger, with a keyboard shortcut shown in a tooltip.
- Its panel **pre-renders** the summary at all times:
  - the positions it will close;
  - the estimated slippage bound;
  - the fees;
  - the cluster.
  
  So one tap goes straight to the wallet prompt. The wallet signature is the confirmation; there are no extra modals.
- It builds close/reduce transactions only: never opens. It works while the protocol is **paused** and while the oracle is **stale**, as far as the program allows.
- If several transactions are needed, use `useSendTransactions`, and show per-position progress, signatures and failures. A partial failure is shown as partial: **never** as "All closed".
- A vitest test covers the builder: it creates only close instructions, for exactly the open positions.

## 6. Zero mock-as-live (non-negotiable)

- **MUST NOT** show mock, seeded-fake or hardcoded numbers as if they were live: no "$1.2M volume", no fake users, no placeholder charts, no invented testimonials.
- Every data surface has designed **Loading / Empty / Error / "Setup required: <ENV_VAR>"** states. A missing RPC URL or feed ID shows "Setup required". It never falls back to fake data.
- Fixtures are allowed **only in tests**. They must be saved from real responses, with their source IDs. Lint: no `fixtures/` imports from `app/` or `src/` (the gate checks this).
- Every number has units. Every signature links to the explorer with the right `?cluster=`.
- Generated art (hero, empty states) is mood, never proof. Credit it in the README ("Art generated with …"), and never show it as product footage.

## 7. Transaction UX checklist (from solana-dev-skill frontend.md)

- Disable inputs while pending.
- Show the signature right after send.
- Track processed → confirmed → finalized.
- Use readable errors for:
  - the user rejecting the signature;
  - the wallet lacking v1 support;
  - insufficient SOL for fees or rent;
  - blockhash expired or dropped;
  - account already initialized;
  - a program error by name.

## 8. Visual quality (distilled from Review/skills/dribbble-frontend, round1-frontend)

- **Layout follows the category leader** for perps terminals (Hyperliquid / Drift style):
  - chart centre;
  - ticket right;
  - positions and orders tabs below;
  - market selector top-left.

  Don't invent a novel information architecture. Be creative in finish only.
- **Own brand:**
  - your own palette and sans + mono pair;
  - no Inter Tight;
  - no glassmorphism by default;
  - never copy another product's logo, colours or copy;
  - never ship third-party reference images (Dribbble or others) in the repo.
- **QA at 1440 and 375:**
  - no horizontal overflow (`document.documentElement.scrollWidth <= innerWidth`);
  - tap targets ≥ 44 px;
  - visible `:focus-visible`;
  - body contrast ≥ 4.5:1;
  - `prefers-reduced-motion` turns animation off;
  - transitions of 150–250 ms.
- Playwright full-page screenshots of every route at both widths go to Drive `02_TRAY2_FRONTEND/shots/<nn>-<route>-<1440|375>.png`.

## 9. Code rules

- TypeScript strict:
  - no `any`;
  - `Array<T>`;
  - async/await;
  - `ensureError(thrownObject)`;
  - descriptive names (`transaction`, `instruction` and `signature` never confused).
- No magic numbers: thresholds come from the config PDA or IDL, through named getters.
- Delete unused code and comments that only restate the code. Label temporary workarounds `// TODO(<condition to delete>)`.
- Env: only `NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_CLUSTER` and `NEXT_PUBLIC_PROGRAM_ID` reach the browser. Never put secrets in `NEXT_PUBLIC_*`.

## 10. Done means (Tray 2 hand-off to Tray 3)

- [ ] `tsc --noEmit`, `vitest run` and `next build` pass locally (Gates 1–3 of `scripts/vercel-gate.mjs`).
- [ ] Tests exist for:
  - the risk parity test;
  - the shock monotonicity test;
  - the stale-banner fail-closed test (initial state, stale, wide, watchdog);
  - the kill-switch builder test;
  - the v1-unsupported wallet path.
- [ ] Screenshots at 1440/375 are uploaded, and the QA checklist in §8 is ticked.
- [ ] Report in ≤ 15 lines, with ✅ for items achieved and ❌ for items remaining, each with its reason.

# AEGIS-PERP — Non-Custodial Perpetuals & Binary Event-Hedge Risk Guard on Solana

> **A seatbelt for leveraged perp traders.** Before you click, Aegis shows the most you can lose. While the trade is open, a Solana program enforces your stop with a fail-closed Pyth oracle check. An optional Yes/No event hedge covers the move you're afraid of. And whatever the oracle is doing, the owner can always get out.

**Status (2026-12-04, UTC / MYT = UTC+8):**
- Protocol **v1.0.1** is live on **Solana Devnet**, with 26 receipt transactions.
- The Next.js terminal builds and passes its tests (see [Testing](#testing)).
- There is **no public deployment yet**. The production Vercel deploy waits for the human Gate 4 approval described in [Release gate](#release-gate-vercel).

---

## The wedge: one trade, three outcomes

Liquidations aren't caused by bad ideas. They come from leverage plus a move you didn't plan for, made worse by stale prices and stuck exits. Aegis turns those three failure points into three explicit guards.

| | Unprotected perp | Aegis Protected | Aegis Protected + Pyth Binary Hedge |
|---|---|---|---|
| Before the click | Margin and leverage only | **Max-loss summary** with every cost listed | Same, plus the hedge's stake shown as a loss you could take |
| Price falls through your plan | Rides the move until liquidation (at 5× a −20% move takes equity to zero) | `trigger_ember_guard_or_hedge` books a **protective stop** at your Stop-Loss Distance | The same stop, plus a **Yes/No event hedge** on SOL/USD settled from Pyth |
| Oracle is stale, wide or wrong-feed | Whatever the venue does | The program **refuses** (`6001` / `6002` / `6004`); it never acts on a bad price | Settlement **refuses**; the stake stays locked until a valid price exists |
| Protocol paused or kill switch pulled | — | New risk is blocked. Protective stops **still run** | Standalone hedges open and settle independently of the mandate |
| "Get me out now" | Venue-dependent | **`emergency_close_position`**: owner-only, *no oracle account in the instruction*. It works while paused, after revoke, and while stale | Same |

**Terminal defaults.** The terminal opens with a populated hypothetical scenario: **1,000 USDC · 5× · 350 bps stop · 50 bps slippage · 5 bps fee per leg**. At its default −7% shock, the Tray 2 quote model shows:

| | Modeled result |
|---|---|
| Unprotected | PnL **−$350** (equity $650) |
| Aegis Protected | Risk-record equity **$965** |
| Modeled loss avoided | **+$315** |
| Max-loss summary before signing | **$1,030** (network fees and rent excluded) |

These figures are an **editable model comparison**, not a quote, not a deposit, and not a guaranteed fill. See the [Truth Boundary](#truth-boundary).

---

## What Is Real, With Receipts

Everything in this section links to a Devnet transaction, a committed file, or a test. Anything without a receipt is listed under [Truth Boundary](#truth-boundary) instead.

| Claim | Receipt |
|---|---|
| The program is deployed to Devnet | Program [`HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E`](https://solscan.io/account/HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E?cluster=devnet). The v1.0.1 upgrade deploy is [`2GSiMx7t…3SmKeX1d`](https://solscan.io/tx/2GSiMx7tQ2KKbYnnpTXhuwHS5T9DusTB5cJr1tDV2SD7RfACKJtMeH2jjpLEStNoCf7g54VMZFxJwcSC3SmKeX1d?cluster=devnet) |
| The shipped binary is the one in the manifest | `verification/program/aegis_guard.so` SHA-256 `99d90efb…07fb6c` = `tray1.complete.json` `programSoSha256`. This is enforced by `tests/unit/release-artifacts.test.ts` |
| A stale oracle is refused | [#6 `trigger_stale_refused`](https://solscan.io/tx/36WFdpPE6N9xdxHH28yAf9SiyLwkHMkknEvmpzqmE561eCnRP52Aj9X6cKWwww4DUfvNskSaWsnwFALcW47ea8CT?cluster=devnet) → `6001 StaleOracleRefused` |
| A wide confidence interval is refused | [#9 `trigger_wide_confidence_refused`](https://solscan.io/tx/2fzDTUb3WpqSNPA7vpZ1JSEWNv3KZ8axQCBnPNVX4d5n9TAjMH4tz1ZPjsGbMh6eka1ipRZmhVaiLvWHBDkCXu7P?cluster=devnet) → `6002 WideConfidenceRefused` |
| The protective stop executes | [#12 `trigger_protective_stop`](https://solscan.io/tx/24bLWL8QgcAj7fF48KJAnw6F3JGruHxUo88dg1b2Ki1o8HvRxo7BsenBpQ937LMnUNdGnNsZABKGrwwvrV6oHPq9?cluster=devnet) |
| Pause blocks new risk; the kill switch is permanent | Opens refused with `6005`: [#15](https://solscan.io/tx/4BwJGmUxkLS3xaAqmyHMy879MoCAQAvJqK3awUgRzarfuibryVjd3rt9ShB358AWMFMwqSJwvFcZvudFv4sjUQZx?cluster=devnet), [#18](https://solscan.io/tx/5T4tmyGMysupbv3fGJtfoUYmBRrTCAbSLebA85KWbpZrhBVEvmWcYcafnSZGGMgZ8HYXQPK5a19AS4VCfxow7eY3?cluster=devnet). Un-pause after revoke refused with `6012`: [#19](https://solscan.io/tx/4DdTcEM8GK5nyev9Lr6Ah5g5zqdEGjiDESrVrpmf4XibPZTy1UFp4g4KJYbhRbmFgBqzQkszrCaN9oZ1qi96XZ27?cluster=devnet) |
| **The owner exits with no oracle, after the kill switch** | [#20 `emergency_close_position`](https://solscan.io/tx/4buuK36TWtwgBbJnEt8aRcdvEMQn1mPXsk3PsBFY5qUkTcq83wUEbDA6Ny1fiTjCyW64eiSTB3Gty4ELZru7XRHr?cluster=devnet), at 21:02Z, almost 4 h after the [revoke](https://solscan.io/tx/5g2K4mxexbsit5wCENc4BEj9qeFL3bymZLasjiyzrZFx9SpGkEgG9fL12Au9WvPnNYALz3ML8iGrZt4xHJ17ydxY?cluster=devnet) at 17:14Z |
| The binary hedge settles fail-closed | Early settlement `6014`, wrong feed `6004` and stale price `6001` were all refused. Then [#26 `settle_after_expiry`](https://solscan.io/tx/568rNAuc3pzA6Z2cUXsixwznCKhFwXaM5xHeoYfi7EB3QhxfdVoxZqhpaNGLwj93xjW6Yc94j2XrXAYKtqdQbHPE?cluster=devnet) succeeded |
| All 26 receipts were re-checked against Devnet RPC | Tray 2 ran `getTransaction` for all 26 signatures (26/26 `rpc_verified`, 2026-12-04T23:14Z), recorded in [`verification/layout-lock/receipts-rpc.json`](verification/layout-lock/receipts-rpc.json). The terminal's `/api/receipts` re-checks them live |
| The contract and receipts are the ones Tray 1 shipped | SHA-256 of `00_GOVERNANCE/api-contract.json` (`27fef313…`), `01_TRAY1_PROTOCOL/devnet-receipts.json` (`5016835f…`) and the IDL (`3c575eca…`) all match `tray1.complete.json`. Audit: [`governance/TRAY1_INTAKE_AUDIT.md`](governance/TRAY1_INTAKE_AUDIT.md) |

### All 26 Devnet receipts

Source: [`01_TRAY1_PROTOCOL/devnet-receipts.json`](01_TRAY1_PROTOCOL/devnet-receipts.json). Program `HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E`. The run took place 2026-12-04, 17:06Z–21:03Z (01:06–05:03 MYT, Dec 5). Of the 26 transactions, **16 are expected successes and 10 are expected refusals**; each refusal matched its exact error code.

| # | Proof | Expected and observed outcome | Slot | Solscan (Devnet) |
|---:|---|---|---:|---|
| 1 | `initialize_mandate` | ✅ success | 529453220 | [`4yKugh2v…qfBnZ2`](https://solscan.io/tx/4yKugh2vq7SFJiTTC7JhuMFu6VzQg4XZN5FFGP5dQX5od3Nqfw8YfSBeL5CLuEqkzBUKKinVd32rhteZgDqfBnZ2?cluster=devnet) |
| 2 | `update_oracle_bounds_wide_window` | ✅ success | 529453228 | [`4UzUqGhv…HuAhdP`](https://solscan.io/tx/4UzUqGhvSaQrMmBPQWw6i4XbxemvNTXK8b3G6JaXkG8CKyivYsdes6WzBVHCXEy1v5mPEMibLeC5zKcg9FHuAhdP?cluster=devnet) |
| 3 | `open_guarded_position` | ✅ success | 529453235 | [`4rfszVbd…w7e6UD`](https://solscan.io/tx/4rfszVbdGEc9CGS74X9PGLMve6EkGdBHnztMqZLJjYjHmYcQpCvYvfrHcnT5LgXjANE7Rf6xtS6MtLg9GUw7e6UD?cluster=devnet) |
| 4 | `trigger_observe` | ✅ success | 529453243 | [`ZTk2r4iB…S4ho26`](https://solscan.io/tx/ZTk2r4iBiRQ2eCdi5zeP1rqv1rrdEiyfqLkVBPZmkVvqNjcFQnsbYvwT8dqnd2T1D9JFo6hfnuGGFXsQtS4ho26?cluster=devnet) |
| 5 | `trigger_observe_again` | ✅ success | 529455149 | [`5ier1y93…cpN2yU`](https://solscan.io/tx/5ier1y93FJ2wnVwH2oqqxq68iuikw6QfqDUbEWzE1186PBc4g1WZPqy4WSwPvfAi7qfLnwp9DNDdCpYo5dcpN2yU?cluster=devnet) |
| 6 | `trigger_stale_refused` | ⛔ refused `6001 StaleOracleRefused` | 529455157 | [`36WFdpPE…7ea8CT`](https://solscan.io/tx/36WFdpPE6N9xdxHH28yAf9SiyLwkHMkknEvmpzqmE561eCnRP52Aj9X6cKWwww4DUfvNskSaWsnwFALcW47ea8CT?cluster=devnet) |
| 7 | `trigger_feed_mismatch_refused` | ⛔ refused `6004 OracleFeedMismatch` | 529455166 | [`fPjdfkyU…tmP5UB`](https://solscan.io/tx/fPjdfkyU4fM4xhLprwGUxUEN66JDxRcnmeGJ21WLMJcZeEPW9tZa4CrFuzETjerDZPRz8vLZL3rWuPK3WtmP5UB?cluster=devnet) |
| 8 | `update_oracle_bounds_tight_conf` | ✅ success | 529455173 | [`3m15dDDm…5NWB8j`](https://solscan.io/tx/3m15dDDmqepTmH9H8AJYbCdsYRPDF33we1g56qk81t9CieRnKxDqVof52ua5NCeZVw5BSin4oESPBsP3ND5NWB8j?cluster=devnet) |
| 9 | `trigger_wide_confidence_refused` | ⛔ refused `6002 WideConfidenceRefused` | 529455181 | [`2fzDTUb3…kCXu7P`](https://solscan.io/tx/2fzDTUb3WpqSNPA7vpZ1JSEWNv3KZ8axQCBnPNVX4d5n9TAjMH4tz1ZPjsGbMh6eka1ipRZmhVaiLvWHBDkCXu7P?cluster=devnet) |
| 10 | `open_guarded_position_for_stop` | ✅ success | 529455189 | [`3znETyJw…cBbghm`](https://solscan.io/tx/3znETyJwjYzTHpEbeMvyPJ8Za4AQ8HtpbyjGyN6XjPQGnMrkp3vgDb1wb8Bh8hLEL2NFzYsgTVntFAEZ2ycBbghm?cluster=devnet) |
| 11 | `update_oracle_bounds_restore` | ✅ success | 529455232 | [`3mmFx1RE…n1GdBy`](https://solscan.io/tx/3mmFx1REFCF1bG9cWwW99QG2j4GvJsHZ8B57hNEvAQH2Q7dg2ocD2Nyv7816Fhve5ykXpBrkXwubvYRXEon1GdBy?cluster=devnet) |
| 12 | `trigger_protective_stop` | ✅ success | 529455240 | [`24bLWL8Q…6oHPq9`](https://solscan.io/tx/24bLWL8QgcAj7fF48KJAnw6F3JGruHxUo88dg1b2Ki1o8HvRxo7BsenBpQ937LMnUNdGnNsZABKGrwwvrV6oHPq9?cluster=devnet) |
| 13 | `trigger_position_not_active_refused` | ⛔ refused `6010 PositionNotActive` | 529455248 | [`28SxdEmR…5umgJE`](https://solscan.io/tx/28SxdEmRbfCcpmXqoyvTdW7ntnQrTmEape5d16tMb7HgXLcdff7RMvQmHLFHH2WqHN6MVqER4HRi79bRRH5umgJE?cluster=devnet) |
| 14 | `set_pause_on` | ✅ success | 529455256 | [`5N8KERHR…2Sfnzj`](https://solscan.io/tx/5N8KERHRFS5bUVZNp94sZZwgstn3mLmBuvPrkvbVEMKn46g9tMbcs21RQfbvnES1FREp2CwRNwkvsy8nF72Sfnzj?cluster=devnet) |
| 15 | `open_while_paused_refused` | ⛔ refused `6005 ProtocolHalted` | 529455264 | [`4BwJGmUx…sjUQZx`](https://solscan.io/tx/4BwJGmUxkLS3xaAqmyHMy879MoCAQAvJqK3awUgRzarfuibryVjd3rt9ShB358AWMFMwqSJwvFcZvudFv4sjUQZx?cluster=devnet) |
| 16 | `set_pause_off` | ✅ success | 529455272 | [`36fKUB79…zocd2D`](https://solscan.io/tx/36fKUB79DcTLSEsWAqwiHqSvGJtfnG3oS4wX2P4onAim51XaP1MfNZ3iNk3S2RjzFebTtC5W5LYdjVq9TCzocd2D?cluster=devnet) |
| 17 | `kill_switch_revoke` | ✅ success | 529455280 | [`5g2K4mxe…17ydxY`](https://solscan.io/tx/5g2K4mxexbsit5wCENc4BEj9qeFL3bymZLasjiyzrZFx9SpGkEgG9fL12Au9WvPnNYALz3ML8iGrZt4xHJ17ydxY?cluster=devnet) |
| 18 | `open_after_revoke_refused` | ⛔ refused `6005 ProtocolHalted` | 529458889 | [`5T4tmyGM…ow7eY3`](https://solscan.io/tx/5T4tmyGMysupbv3fGJtfoUYmBRrTCAbSLebA85KWbpZrhBVEvmWcYcafnSZGGMgZ8HYXQPK5a19AS4VCfxow7eY3?cluster=devnet) |
| 19 | `set_pause_after_revoke_refused` | ⛔ refused `6012 AlreadyRevoked` | 529458897 | [`4DdTcEM8…96XZ27`](https://solscan.io/tx/4DdTcEM8GK5nyev9Lr6Ah5g5zqdEGjiDESrVrpmf4XibPZTy1UFp4g4KJYbhRbmFgBqzQkszrCaN9oZ1qi96XZ27?cluster=devnet) |
| 20 | `emergency_close_position` | ✅ success | 529512206 | [`4buuK36T…u7XRHr`](https://solscan.io/tx/4buuK36TWtwgBbJnEt8aRcdvEMQn1mPXsk3PsBFY5qUkTcq83wUEbDA6Ny1fiTjCyW64eiSTB3Gty4ELZru7XRHr?cluster=devnet) |
| 21 | `open_binary_hedge` | ✅ success | 529512256 | [`RK4gN3GL…aE8Ssj`](https://solscan.io/tx/RK4gN3GLETJaQ2sCkSaiN9HJpDm5dkuAtwTpmTuDJ8oA4HWCCpK5Xr6C8GzNGQ9bE519N3HQjHbjWfXkyaE8Ssj?cluster=devnet) |
| 22 | `open_binary_hedge_second` | ✅ success | 529512264 | [`3ru1jHgA…aTEutW`](https://solscan.io/tx/3ru1jHgArVgLJDLfPknGHjdk2z5WtTXwf6WuBCYENEEc2Zj5BtUoaT8qENvsUyVpWCMoMW4bSBxjG3TLRxaTEutW?cluster=devnet) |
| 23 | `settle_before_expiry_refused` | ⛔ refused `6014 BinaryNotExpired` | 529512272 | [`4Te5b93t…NcHxWr`](https://solscan.io/tx/4Te5b93tGY2ShMaUB6fMrh7iApUupXB4JXFwF9RJytjLZSdDPMaX7mXdKuokNbjXfQ2rn2SNZSw6AZMJjtNcHxWr?cluster=devnet) |
| 24 | `settle_feed_mismatch_refused` | ⛔ refused `6004 OracleFeedMismatch` | 529512456 | [`4JmZ8JjJ…14mhuP`](https://solscan.io/tx/4JmZ8JjJAqvYvPWYgCJjCYwpucRmPGbzUTDgjNBU66G1Q8kxaYCzcrwzYxEqUb5SqnubTR54rRj962kbzV14mhuP?cluster=devnet) |
| 25 | `settle_stale_refused` | ⛔ refused `6001 StaleOracleRefused` | 529512464 | [`3BAYz5tX…JVxugk`](https://solscan.io/tx/3BAYz5tXXuXuJHWDFkWRY1SihHD6GHpArVVNTWzsLaMjFELWjJq3RY4cZtcj1bUhubZA8DXmCMNW37LAXgJVxugk?cluster=devnet) |
| 26 | `settle_after_expiry` | ✅ success | 529512472 | [`568rNAuc…dQbHPE`](https://solscan.io/tx/568rNAuc3pzA6Z2cUXsixwznCKhFwXaM5xHeoYfi7EB3QhxfdVoxZqhpaNGLwj93xjW6Yc94j2XrXAYKtqdQbHPE?cluster=devnet) |

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Trader's browser"]
    UI["AEGIS terminal<br/>Next.js 16 · apps/web"]
    W["Wallet Standard wallet<br/>signs every transaction"]
  end
  subgraph Server["Next.js route handlers · apps/web/app/api"]
    PY["/api/pyth + /api/pyth/stream<br/>Mainnet reference prices, read-only"]
    BI["/api/binary<br/>Devnet PriceUpdateV2 discovery,<br/>bounded and revalidated"]
    RC["/api/receipts<br/>re-verifies the 26 signatures"]
    ST["/api/state<br/>mandate and position reads"]
  end
  SDK["@aegis/sdk<br/>@solana/kit + Codama client · packages/sdk"]
  subgraph Devnet["Solana Devnet"]
    P["aegis_guard program<br/>HTVmc9oL…eR8E"]
    M[("Mandate PDA<br/>seed 'mandate'")]
    POS[("Position PDA<br/>'position', owner, mandate, id")]
    BH[("BinaryHedge PDA<br/>'binary', owner, id · holds the SOL stake")]
    PU["Pyth PriceUpdateV2<br/>owner = receiver rec5EKMG…"]
  end
  UI --> SDK --> W --> P
  UI --> PY & BI & RC & ST
  P --- M & POS & BH
  P -- "read_price_fail_closed<br/>(only call site)" --> PU
```

### Fail-closed lifecycle: guarded position

```mermaid
stateDiagram-v2
  [*] --> Active: open_guarded_position<br/>(refused if paused or revoked: 6005,<br/>or daily loss limit hit)
  Active --> Active: trigger, price inside the plan<br/>(observe, no state change)
  Active --> Stopped: trigger, price through the stop<br/>(protective stop + loss booked)
  Active --> Hedged: trigger, adverse move ≥ auto-hedge threshold
  Active --> Refused: trigger with a stale, wide, wrong-feed<br/>or ≤0 price (6001 / 6002 / 6004 / InvalidOraclePrice)
  Refused --> Active: no state change, so a valid price can retry
  Active --> Closed: emergency_close_position<br/>(owner only, no oracle, works paused / revoked / stale)
  Stopped --> Closed: emergency_close_position (rent back to the owner)
  Hedged --> Closed: emergency_close_position
  Closed --> [*]
```

### Fail-closed lifecycle: binary Yes/No hedge

```mermaid
stateDiagram-v2
  [*] --> Open: open_binary_hedge<br/>(SOL stake moved into the PDA,<br/>expiry in now+30 s … now+30 d)
  Open --> Open: settle before expiry → 6014 BinaryNotExpired
  Open --> Open: settle with a stale (>3600 s), wide (>100 bps)<br/>or wrong-feed price → refused, stake stays locked
  Open --> SettledWin: settle after expiry, valid price<br/>Yes wins if price ≥ target, No wins if below<br/>→ stake refunded (no extra profit)
  Open --> SettledLoss: settle after expiry, losing side<br/>→ stake forfeited to the mandate
  SettledWin --> [*]
  SettledLoss --> [*]
  note right of Open: A second settle is refused (6015 BinaryAlreadySettled)
```

---

## Truth Boundary

**What Aegis is not**
- **It is not a perp exchange.** Positions are **risk records** inside the Aegis program. Aegis does not open, close or liquidate trades on any external perp venue. `emergency_close_position` closes the *Aegis risk record* and returns its rent; it does **not** exit an external trade.
- **"Non-custodial" applies to the perp guard only.** Guard positions hold no user funds. The **binary hedge is a funded escrow**: the user's SOL stake sits in a program PDA until settlement.
- **The binary hedge is not insurance and not a profit market.** A win refunds the stake only. A loss forfeits the whole stake to the mandate. The settlement price is the valid observation at the time the owner settles after expiry, **not** a historical price fixed at expiry. If no valid price exists, the stake stays locked; there is no early withdrawal. Binary rent is not reclaimed.
- **Comparisons in the terminal are modeled.** The 1,000 USDC · 5× · 350 bps scenario, the ±15% shock and the "loss avoided" figure are editable hypothetical assumptions, labeled in the UI. When no feed exists yet, an explicitly labeled $100 anchor and a 750 bps auto-hedge assumption are used. They never authorize execution.

**Simulated vs. live**
- **Live on Devnet:** the 26 receipts above. The terminal builds and simulates real Devnet transactions (emergency close, binary open and settle) for a wallet to sign. **No user-wallet transaction has been signed end-to-end yet.**
- **Real but read-only:** the SOL/BTC/ETH ticker reads **Mainnet reference** Pyth PriceUpdateV2 accounts with owner, discriminator, verification, feed, age and confidence checks. Mainnet data **never** authorizes Devnet settlement.
- **Simulated:** the shock and scenario panes, protective bands and payoff comparisons.
- **Disabled on Devnet:** the guarded open is shut off because the Devnet mandate was **revoked** by the kill-switch proof (#17). This is intentional, and the terminal says so.

**Not done**
- **No mainnet deployment and no security audit.**
- **No full accessibility audit.**
- **No signed end-to-end test with a user's wallet.** The Devnet proofs were signed by the deployer.
- **No Playwright run and no archived screenshots.** Tray 2 used an allowed browser-verification fallback, recorded in `verification/layout-lock/browser-qa.json`.
- **No independent check of the deployed ProgramData hash against the committed `.so`.**
- Tray 3 re-checked the receipts' **structure and logs**, but its sandbox cannot reach Devnet RPC. The RPC re-check above is Tray 2's evidence, and the terminal repeats it live.

**Trust assumptions**
- **The mandate authority (admin) can:**
  - **pause and un-pause** (`set_pause`);
  - tune the oracle bounds, but only **inside hard clamps**: max age 5–3600 s, confidence 1–100 bps (`update_oracle_bounds`);
  - pull the **kill switch** (`kill_switch_revoke`). It is permanent: there is no un-revoke instruction, and every later admin action is refused with `6012`.
- **The Pyth feed is pinned** to the SOL/USD feed ID `ef0d8b6f…80b56d`, a program constant that is never taken from arguments. The PriceUpdateV2 account must be owned by the Pyth receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`. Verification uses `get_price_no_older_than` (Full Wormhole verification only); there is no unchecked path.
- **The program is upgradeable.** v1.0.1 was deployed as an upgrade at the same program ID. The upgrade authority is expected to be the Tray 1 deployer key, but Tray 3 has **not** independently verified it.

**When the oracle is stale**

| Instruction | Behaviour |
|---|---|
| `trigger_ember_guard_or_hedge` | **Refuses** (`6001` / `6002` / `6004` / `InvalidOraclePrice`) with no state change; it can be retried |
| `settle_binary_hedge` | **Refuses**; the stake stays locked |
| `emergency_close_position` | **Works**: it has no oracle account at all |
| `open_guarded_position`, `open_binary_hedge` | Take no oracle account. Opens are gated by pause/revoke (guarded) or by expiry bounds (binary) |
| Fallback | **None**: no last-good cache, no admin override, no TWAP substitution |

---

## 2-minute judge quickstart

**No install (about 60 s)**
1. Open the program on [Solscan Devnet](https://solscan.io/account/HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E?cluster=devnet).
2. Open [#6 stale-oracle refusal](https://solscan.io/tx/36WFdpPE6N9xdxHH28yAf9SiyLwkHMkknEvmpzqmE561eCnRP52Aj9X6cKWwww4DUfvNskSaWsnwFALcW47ea8CT?cluster=devnet). The logs show `Error Number: 6001`.
3. Open [#20 emergency close after the kill switch](https://solscan.io/tx/4buuK36TWtwgBbJnEt8aRcdvEMQn1mPXsk3PsBFY5qUkTcq83wUEbDA6Ny1fiTjCyW64eiSTB3Gty4ELZru7XRHr?cluster=devnet). The instruction has three accounts and no oracle.
4. Open [#26 binary settlement](https://solscan.io/tx/568rNAuc3pzA6Z2cUXsixwznCKhFwXaM5xHeoYfi7EB3QhxfdVoxZqhpaNGLwj93xjW6Yc94j2XrXAYKtqdQbHPE?cluster=devnet). It succeeded only after three refused attempts (#23–#25).

**Run the terminal locally (about 60 s after install)**

```sh
git clone https://github.com/bitfarmnetwork/fariztiger && cd fariztiger
npm ci                 # postinstall builds packages/sdk
npm run build          # next build apps/web
npm start              # http://localhost:3000 (binds 0.0.0.0)
```

Open the receipts drawer to watch the 26 signatures re-verify against Devnet. Connect a Devnet wallet to try emergency close or a Yes/No hedge; every action is simulated before the wallet prompt.

---

## Local setup

| Tool | Version | Needed for |
|---|---|---|
| Node.js | ≥ 22.12 (24 recommended, see `.nvmrc`) | terminal, SDK, tests |
| npm | 10.x | workspaces (`apps/web`, `packages/sdk`) |
| Rust + Anchor CLI | Anchor **1.2.1** | `anchor build`, `cargo test` (Gate 2) |
| Solana / Agave CLI | **4.1.2** | program builds and Devnet deploys |

**Environment variable names only** (public Devnet values ship in `apps/web/.env.production`):

| Variable | Scope |
|---|---|
| `NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_CLUSTER`, `NEXT_PUBLIC_PROGRAM_ID` | Public |
| `DEVNET_PYTH_SOL_ACCOUNTS`, `PYTH_HERMES_ACCESS_TOKEN` | Server only, optional |
| `AEGIS_DEPLOYER_KEYPAIR` | Protocol operator only |
| `AEGIS_PROGRAM_SO` | Tests, optional |

Never put a credential-bearing RPC URL in a `NEXT_PUBLIC_*` variable.

```text
apps/web/               Tray 2 terminal (Next.js 16, React 19, Tailwind 4) + DESIGN.md / HANDOFF.md
packages/sdk/           @aegis/sdk: @solana/kit + Codama-generated client
programs/aegis-guard/   Tray 1 Anchor 1.2.1 program + Rust suites
00_GOVERNANCE/          api-contract.json v1.0.1 (Tray 1 ↔ Tray 2 contract)
01_TRAY1_PROTOCOL/      devnet-receipts.json (26), tray1.complete.json, IDL
verification/           Tray 2 QA evidence (RPC replays, browser QA) + pinned program binary
tests/unit, tests/*.ts* Unified Vitest suite (protocol + web)
tests/integration/      Devnet suite (network + deployer key)
scripts/                vercel-gate.mjs, prove-devnet.ts, integrity.mjs
governance/, skills/    Tray playbooks, audits, approvals (Gate 4)
```

## Testing

| Command | What | Count |
|---|---|---|
| `npm test` | Unified hermetic Vitest suite (Gate 2) | **145 passed, 0 skipped** across 20 files |
| ↳ `npm run test:unit` | `protocol` project: SDK math, PDAs, errors, contract, LiteSVM, release-artifact pins | 58 |
| ↳ `npm run test:web` | `web` project: terminal, risk model, receipts, binary, readability; 14 run the real SBF binary | 87 |
| `npm run test:rust` | Rust suites: `guard_flow`, `negative_suite`, `property_math`, `binary_exit_suite` | 39 (Tray 1-reported; needs a Rust toolchain) |
| `npm run test:integration` | Devnet re-verification of every receipt (needs RPC + `AEGIS_DEPLOYER_KEYPAIR`; rewrites the receipts file) | 2 |
| `npm run typecheck` | `tsc --noEmit` for the protocol (`tsconfig.json`) and the terminal (`tsconfig.web.json`) | 0 errors |
| `npm run integrity` / `npm run test:browser` | Tray 2 integrity scan / Playwright spec | — |

The LiteSVM tests load a fresh `target/deploy/aegis_guard.so` when it exists. Otherwise they load the committed release binary, whose hash is pinned to the manifest.

## Release gate (Vercel)

`vercel.json` sets `"git": { "deploymentEnabled": false }`, so no push or PR deploys anything. Releases go only through [`scripts/vercel-gate.mjs`](scripts/vercel-gate.mjs):

| Gate | Runs | Latest result (Tray 3 sandbox, 2026-12-04) |
|---|---|---|
| 0 Integrity | placeholder, skip and only scan; mock-as-live scan of `apps/web`, `packages/sdk` | **PASS** (28 test files) |
| 1 Types | `tsc --noEmit` × 2 projects | **PASS** |
| 2 Tests | `vitest run` + `anchor build` + `cargo test` | Vitest **145/145 PASS**. `anchor build` and `cargo test` **cannot run in the sandbox** (no Rust toolchain; crates.io unreachable). The owner's machine runs them |
| 3 Build | `next build apps/web` | **PASS** |
| 4 Approval | committed `governance/approvals/<milestone>.json` + typed TTY confirmation, then `vercel deploy --prod` | Not run: human-only |

The exact owner procedure is in [`governance/approvals/README.md`](governance/approvals/README.md).

## Credits & license

- **Protocol:** Anchor, Pyth (pull oracle, PriceUpdateV2), `@solana/kit`, Codama, LiteSVM.
- **Terminal:** Next.js, React, Tailwind CSS.
- **Fonts:** Space Grotesk and JetBrains Mono, self-hosted under the SIL OFL (licenses in `apps/web/public/fonts/`).
- **Token marks:** CC0 vectors from spothq cryptocurrency-icons, with a modified SOL gradient (`apps/web/public/tokens/LICENSE.md`). They do not imply endorsement by any token project.
- **Tooling:** built by three AI-assisted trays (Protocol, Terminal UX, Release QA) under the playbooks in [`skills/`](skills/).
- **License:** Apache-2.0, as declared in `package.json`.

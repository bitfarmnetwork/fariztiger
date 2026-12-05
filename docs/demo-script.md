# AEGIS-PERP — 2-minute demo script (hackathon video)

**Hard cap: 2:00.** The recording is a 1440×900 screen capture at 100% zoom with no edited program output. Every scene carries a provenance badge in the top-right corner.

| Badge | Meaning |
|---|---|
| `LIVE · Devnet` | A real transaction or account read on Solana Devnet |
| `LIVE · Mainnet reference (read-only)` | A real Pyth Mainnet account read, never used to authorize anything |
| `SIMULATION` | The terminal's labeled hypothetical model |
| `RECEIPT · Devnet` | A recorded proof transaction from `01_TRAY1_PROTOCOL/devnet-receipts.json`, opened on Solscan |

## Pre-flight (off camera)

1. `npm ci && npm run build && npm start`, then open `http://localhost:3000`. For a public URL, use the Vercel deploy only after Gate 4.
2. Fund a fresh Devnet wallet (Wallet Standard, e.g. Phantom or Solflare set to Devnet) from the Solana Devnet faucet with about 1 SOL ¹.
3. Open these four Solscan tabs in advance:
   - the program `HTVmc9oL…eR8E`
   - receipt #6 `trigger_stale_refused`
   - receipt #20 `emergency_close_position`
   - receipt #26 `settle_after_expiry`

   Links are in the README's receipts table.
4. Check that `/api/binary` shows the Devnet oracle as **FRESH**. If it isn't fresh, skip the optional live settle in 1:30 and use receipt #26 ².

## Shot list

| t | Beat | On screen | Voice-over (≈ 290 words total) | Badge |
|---|---|---|---|---|
| 0:00–0:12 | **Hook** | Terminal landing: SOL/BTC/ETH ticker with publish ages, clay/glass ticket | "Most perp traders don't lose on bad ideas. They lose on leverage, a move they didn't plan for, and exits that don't work when prices go stale. AEGIS is a risk guard on Solana for exactly that." | `LIVE · Mainnet reference (read-only)` |
| 0:12–0:30 | **Max loss before the click** | Ticket pre-filled with 1,000 USDC · 5× · 350 bps stop-loss distance. Zoom on the *Max Loss Summary*, the *Protected Floor Price* and the *Stop-to-Liquidation Buffer* | "Before anything is signed, you see the most you can lose: protected floor, stop-to-liquidation buffer, fees and slippage. Every input is editable, and every number is labeled as a model." | `SIMULATION` |
| 0:30–0:50 | **Three outcomes** | Drag the shock to −7%, then −15%. Show the comparison: Unprotected vs *Aegis Protected* vs *Aegis Protected + Binary Hedge* | "Same shock, three outcomes. Unprotected: minus three-fifty. With the Aegis stop: the risk record keeps nine-sixty-five. That three-hundred-fifteen-dollar gap is a modeled comparison, not a promise, and the terminal says so." | `SIMULATION` |
| 0:50–1:10 | **The program refuses bad prices** | Solscan receipt #6: logs show `Error Number: 6001 StaleOracleRefused`. Cut to the README's "When the oracle is stale" table | "Protection only matters if it can't be fooled. The program reads Pyth with full verification and a pinned SOL/USD feed. A stale price is refused. A wide confidence band is refused. There's no fallback and no admin override; it fails closed." | `RECEIPT · Devnet` |
| 1:10–1:30 | **Binary Yes/No hedge, live** | *Event hedge* mode: SOL/USD target, 0.05 SOL stake, expiry 45 s, loss/lock acknowledgment checked. The simulation passes, the wallet prompt appears, then sign. The signature appears with its Solscan link | "Add a Yes/No event hedge on SOL. This is a real Devnet transaction: the stake goes into a program account. If my side wins, I get the stake back; if it loses, the stake is forfeited. It's a hedge, not a lottery ticket." | `LIVE · Devnet` |
| 1:30–1:45 | **Settlement fails closed** | Receipt #23 `6014 BinaryNotExpired` → #25 `6001` stale refused → #26 success. *Optional:* settle the 1:10 hedge live after expiry ³ | "Settle too early: refused. Stale price: refused, and the stake stays locked. Only a valid price after expiry settles it." | `RECEIPT · Devnet` (or `LIVE · Devnet`, shown `sped up 3×` if the expiry wait is cut) |
| 1:45–1:55 | **The owner always gets out** | Receipt #20 `emergency_close_position`: three accounts, no oracle, dated about 4 h after the kill-switch receipt #17 | "And the exit. Emergency close takes no oracle account at all. It worked here four hours after the kill switch was pulled. Paused, revoked or stale, the owner gets out." | `RECEIPT · Devnet` |
| 1:55–2:00 | **Receipts close** | Terminal receipts drawer: 26/26 re-verified against Devnet RPC → README "What Is Real, With Receipts" | "Twenty-six Devnet transactions, every one linked. AEGIS-PERP." | `LIVE · Devnet` |

## Footnotes (disclose in the video description)

1. **Funding:** the demo wallet was funded from the public Devnet faucet off camera.
2. **Oracle freshness is time-bound.** `/api/binary` validates a bounded set of Devnet PriceUpdateV2 candidates. If none is fresh, settlement stays disabled and the video uses recorded receipt #26.
3. **Expiry wait:** settlement needs at least 30 s after open, and the 45 s wait is cut or sped up with an on-screen `sped up N×` badge. The settlement price is the valid observation *when the owner settles*, not a price fixed at expiry.
4. **Guarded open is not shown live.** The Devnet mandate was permanently revoked by the kill-switch proof (#17), so `open_guarded_position` is refused (`6005`, receipt #18). That is the kill switch working as designed. A new wallet has no position record to close, so the emergency close is shown through receipt #20.
5. **The proofs were signed by the Tray 1 deployer key.** The live binary open in 1:10 is the only user-wallet transaction in the video.

## Rules

- **Never edit real program output.** Redact only with a visible box.
- **Simulated panes always keep their `SIMULATION` label on screen**; no "liquidated" or "saved $X" headline without that label.
- **AI-generated clips or art are mood only**: they are never presented as product footage, and they are credited.
- **Before sending, QA a contact sheet**, one frame every 4 s. Check that:
  - the text is readable (the terminal's minimum is 14 px);
  - nothing is cut off;
  - no frozen stretch lasts longer than 6 s;
  - the total runtime is ≤ 2:00.

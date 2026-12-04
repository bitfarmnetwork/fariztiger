---
name: skill-release-qa-gate
version: 1.0.0
tray: 3
audience: Tray 3 (Integration, adversarial QA, docs, GitHub push, Vercel gatekeeping)
status: MANDATORY
upstream: solana-foundation/solana-dev-skill v2.9.0 (security.md, testing.md, agent safety guardrails W009/W011)
sources:
  - Review/skills/judge-skill/SKILL.md + briefs/round0..round3 (Drive 1PdMU5B3ntkRaAUf9pa0tcATWDxA9g8hX, 1jelF2yr…)
  - Review/skills/idea-judge/SKILL.md (Drive 1yWurnoy0yiW9K9C7OTSedwg3DE7n_ggf)
  - Review/skills/orchestrate/SKILL.md + templates/RULES.md (Drive 1zin64nWBF5DqsmMz7jBwuxOyERd0vEuR, 1BPav7ab…)
  - Review/scripts/publish-skill.sh (never force-push)
  - Review/to audit.txt (README + success-criteria rules)
---

# SKILL_RELEASE_QA_GATE (Tray 3)

Tray 3 is the only tray that merges to `main`, pushes releases and deploys. Its job is to **refuse** anything that can't prove itself.
Guiding principle: **Real failure > fake success.**

---

## 1. Intake review (every Tray 1 / Tray 2 hand-off, before merge)

Run these checks on the diff. Any hit blocks the merge until it is explained or fixed.

| Check | Command / method | Block if |
|---|---|---|
| Deleted tests | `git diff --diff-filter=D --name-only origin/main... -- '*test*' '*spec*' 'tests/**'` | any test file is deleted without a written reason |
| Weakened tests | the largest test diffs; grep for removed `expect(`/`assert` lines and added `.skip`, `.only`, `.todo` | the assertion count goes down, or a skip/only is added |
| Placeholder tests | `assert.ok(true)`, `expect(true).toBe(true)`, empty `test()` bodies (the gate scans for these automatically) | any match |
| Test count | before vs after, from the vitest JSON and the cargo test output | after < before |
| Gutted config/docs | diff stats on `.env.example`, `README.md`, `docs/**` | large deletions with no matching feature removal |
| Secrets | `git diff --cached --name-only` plus a pattern scan for `.env`, `*keypair*.json`, `id.json`, private-key patterns | any secret staged |
| Mock-as-live | grep `app/` and `src/` for imports of `fixtures/`, `mock`, hardcoded USD amounts | any hit in a runtime path |
| Banned deps | `package-lock.json` contains `@solana/web3.js@1`, `@coral-xyz/anchor`, `bs58`, `@solana/wallet-adapter`; a `yarn.lock` exists | any present |
| Address hygiene | grep `toLowerCase()`/`toUpperCase()` next to address, pubkey, signature or mint | any hit |
| Oracle bypass | grep `get_price_unchecked`, `VerificationLevel::Partial` in `programs/` | any hit on a fund-moving path |

Commit messages describe only their own diff. **Never force-push.** Never rewrite published history (from `publish-skill.sh`).

## 2. Adversarial and negative test enforcement

The release is blocked unless **all** of these exist and pass. Each must assert the **exact** error code or UI state:

**Protocol (Tray 1, SKILL_PROTOCOL_SOLANA §6):**
1. `StaleOracleRefused`
2. `WideConfidenceRefused`
3. wrong feed or wrong owner refused
4. `InvalidOraclePrice`
5. `MathOverflow` on extreme inputs
6. wrong signer, authority or PDA refused
7. reinit refused
8. bad Token-2022 extension, or plain `transfer`, refused
9. paused: open refused **and close allowed**
10. post-CPI reload delta
11. zero amount and slippage refused

**Frontend (Tray 2, SKILL_TERMINAL_UX §10):**
- risk parity with the program;
- shock monotonicity;
- stale banner fails closed (initial, stale, wide, watchdog);
- kill switch builds only close instructions;
- wallet without v1 support handled.

Tray 3 also writes **its own** red-team tests. These go in `tests/adversarial/` and are owned by Tray 3:
- a replay of a stale `PriceUpdateV2` from an earlier slot;
- a duplicate mutable account in one instruction;
- `remaining_accounts` spoofing;
- a fee-on-transfer mint crediting the sent amount instead of the received amount;
- the UI with the RPC env var unset, which must show "Setup required", not data.

Record the counts per suite in `docs/test-report.md`, generated from real runner output (vitest JSON reporter, cargo test summary). **Never hand-typed.**

## 3. README.md (required sections, in this order)

1. **Purpose:** what problem it solves, in two sentences, for a non-crypto judge.
2. **What Is Real, With Receipts.** One table:

   | Claim | Receipt |
   |---|---|
   | Program deployed to Devnet | `programId` + deploy signature + explorer link, from `deployments/devnet.json` |
   | Stale oracle is refused | proof signature with `error:StaleOracleRefused` + the test name |
   | … | … |

   - Every row links to a signature, a test name plus the CI/gate log, or a file path.
   - A claim with no receipt is **not listed**. If it's work in progress, it goes under "Pending" with status `pending`.

3. **Truth Boundary.** Plain bullets covering:
   - **Simulated, not live:** the Shock Simulator and any local-fork footage, with labels.
   - **Not done:** no mainnet; no audit; any feature that isn't built.
   - **Trust assumptions:** the admin can pause; the Pyth feed ID and thresholds are admin-configurable within hard bounds; the upgrade authority is held by X.
   - **Behaviour when the oracle is stale:** which instructions refuse and which still work.
4. **Major Concepts:** the PDAs (seeds and authority), state accounts, instruction list, and the oracle flow.
5. **Setup:** prerequisites with versions (Anchor 1.2.x, Agave 4.1.x, Node ≥ 20.18, Surfpool), and the env var names. Never values.
6. **Testing:** `npm test`, the unit / integration / adversarial commands, and the current counts (linked to `docs/test-report.md`).
7. **Usage / Deploy:** Devnet steps, then the gate (`node scripts/vercel-gate.mjs`).
8. **Credits:** generated art, video and tools used, plus the license.

Style:
- No "complete implementation" or "all features working" meta-claims; receipts speak.
- No "smart contract", "gas" or "on-chain". Use "program", "transaction fees", "onchain".
- Time zones: UTC plus the team's local time (MYT, UTC+8).

## 4. `docs/demo-script.md` (2 minutes, hard cap)

| t | Beat | On screen | Provenance badge |
|---|---|---|---|
| 0:00–0:20 | The problem, in plain words | the terminal landing | — |
| 0:20–0:45 | Connect wallet; ticket shows **Max loss before the click** | the ticket with the disclosure | `LIVE · Devnet` |
| 0:45–1:05 | Shock Simulator: drag to −20% and see liquidation | the simulator, with the SIM badge visible | `SIMULATION` |
| 1:05–1:25 | Open a position; the signature appears; explorer link | the wallet prompt, then the explorer | `LIVE · Devnet` |
| 1:25–1:45 | The oracle goes stale: red banner, submit disabled; the program refuses with `StaleOracleRefused` | the banner, plus the failing tx in the explorer | `LIVE · local Surfpool fork` (time travel disclosed) |
| 1:45–2:00 | Kill Switch: one tap, close all; then the receipts table from the README | the wallet prompt, then the README | `LIVE · Devnet` |

Rules (from judge-skill rounds 2 and 3):
- Every scene carries a provenance badge.
- Off-camera steps go in the script's footnotes: clock jumps, funding, admin calls.
- **Never edit real program output.** Redact only with a visible box.
- A speed-up gets an on-screen "sped up N×" badge.
- Generated clips or art are mood only: never presented as product footage, and credited.
- Before sending, QA a contact sheet (one frame every 4 s): readable text, nothing cut off, no frozen stretch over 6 s.

## 5. Vercel Deployment Gate (strict)

**Static guard, committed in `vercel.json`:**

```json
{ "git": { "deploymentEnabled": false } }
```

No push, branch or PR triggers a deployment. Deploys happen only through `scripts/vercel-gate.mjs`.

**The gate (`node scripts/vercel-gate.mjs`).** Every gate fails closed. A missing tool, a missing config or zero tests is a **FAIL**, never a skip.

| Gate | What runs | Fails when |
|---|---|---|
| 0 Integrity | placeholder, skip and only scan of test files; `fixtures/` imported from runtime code | any hit |
| 1 Types | `npx --no-install tsc --noEmit` | no `tsconfig.json`, no local TypeScript, or any type error |
| 2 Tests | `npx --no-install vitest run` (JSON reporter) **and**, when `Anchor.toml` is present, `NO_DNA=1 anchor build` + `cargo test` (LiteSVM/Mollusk) | any failure, **zero tests collected**, no `Anchor.toml` (protocol missing), or zero Rust tests |
| 3 Build | `npx --no-install next build` | no local Next.js, or the build fails |
| 4 Human milestone approval | only with `--deploy-prod` | see below |

**Gate 4 needs all of these:**
1. Gates 0–3 have passed in **this** run.
2. A clean worktree, and HEAD has been pushed to `origin`.
3. A committed approval record at `governance/approvals/<milestone>.json`:

   ```json
   { "milestone": "M1-devnet-demo", "commit": "<full HEAD sha>", "scope": "vercel-prod",
     "approved_by": "<human name or GitHub handle>", "approved_at_utc": "2026-12-..T..Z" }
   ```

   - `commit` must equal HEAD exactly.
   - `scope` must be `vercel-prod`.
   - The file must be tracked and unmodified.
4. An **interactive TTY**: the human types `DEPLOY <short-sha>`. Non-interactive runs (CI, agents, piped stdin) are refused outright.

Only then does it run `npx --no-install vercel deploy --prod`.

Every run writes `.gate/report.json` (gitignored). Tray 3 uploads that report and the deploy URL to Drive `03_TRAY3_RELEASE_OUTBOX/`.

**Hard rules for agents (Tray 3 included):**
- Agents **never** write the approval file, and never type the TTY confirmation.
- No agent calls `vercel deploy --prod`, or the Vercel API `create_deployment` with `target: production`, outside the gate.
- A Preview deployment also needs Gates 0–3 to pass, plus an explicit human request in chat.
- Mainnet transactions, making a repo public, and submitting forms all need explicit human approval (orchestrate's "real gates", plus solana-dev-skill W009).

## 6. Delivery and reporting

- Report in plain words, ≤ 15 lines:
  - ✅ items done, with links or receipts;
  - ❌ items remaining, with the blocker and who must act;
  - what only the human can do, and by when (UTC + MYT).
- Deliver each result as it lands; don't batch. When you report BLOCKED, name the exact env var, account or approval needed.
- Judge honestly (idea-judge): score what exists and runs today, not the pitch. Name the weakness first.

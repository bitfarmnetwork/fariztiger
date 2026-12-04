# Skill Audit Report: `Review/` → `00_EXTRACTED_SKILLS/` v1.0.0

- **Auditor:** Tray 3, the parent storage owner
- **Date:** 2026-12-04 (UTC)
- **Parent folder:** `Hackathon` (`1VSFFHps9puzegjZTmrKNzWaQYaKNN_HF`)
- **Upstream baseline:** `solana-foundation/solana-dev-skill` **v2.9.0**, commit `a21c280e4e4175a496169fd8c63660da1ccf724d` (2026-12-03), cloned and read directly

## 1. Inventory scanned (`Review/`, `1u7rNTNuG3U9HB5cLVOM_LR4f8T3ORS_D`)

| Path | Drive ID | Read | Disposition |
|---|---|---|---|
| `to audit.txt` (13.5 KB) | `1erOQFUgyMJ4yz26FffgPwZR6QlHFhI6r` | full | **Core source**: Solana and TS rules, mostly adopted (see §3) |
| `skills/orchestrate/SKILL.md` | `1zin64nWBF5DqsmMz7jBwuxOyERd0vEuR` | full | Partially adopted: evidence-required, never force-push, human-only gates. The autopilot and the Stop hook are rejected |
| `skills/orchestrate/templates/codex-brief.md`, `RULES.md` | `1EwjwciL…`, `1BPav7ab…` | full | Adopted: no mocks, fail loudly "Setup required", don't weaken tests, credential sweep |
| `skills/orchestrate/scripts/*` (orch.py, codex-run.sh, install-hooks.sh, check-workers.sh) | `1c3no72b…` etc. | listed | Not imported: local Claude/Codex harness tooling that installs session hooks |
| `skills/judge-skill/SKILL.md` + `briefs/round0–3` | `1PdMU5B3…`, `1jXe2fNA…`, `1-QVeWNS…`, `1klQ9iy5…`, `1WZePieo…` | full | Adopted into Tray 3: intake review (deleted/weakened tests, gutted docs, secrets), provenance badges, never edit real output |
| `skills/judge-skill/scripts/*` | `1-d7aUya…` etc. | listed | Not imported (local tooling) |
| `skills/idea-judge/SKILL.md` | `1yWurnoy0yiW9K9C7OTSedwg3DE7n_ggf` | full | Adopted: honest scoring and "judge what runs today" (Tray 3 §6) |
| `skills/grok-ideation/SKILL.md` + templates/scripts | `1qeIxUfF…` | full | Out of scope (ideation phase). Its browser automation of signed-in grok.com is **rejected** |
| `skills/dribbble-frontend/SKILL.md`, `README.md`, `LICENSE`, `.gitignore`, `scripts/pick.py` | `1lCo5JVr…`, `15I8diZg…` | full (SKILL, README) | Principles adopted into Tray 2 §8 (leader layout, own brand, real data, 1440/375 QA). The private image library and its absolute Mac paths are **not** usable or importable |
| `skills/chatgpt-assets/SKILL.md` | `1Jweo5Gi…` | full | Art-honesty rules only (credit, never as proof). Browser automation of the signed-in ChatGPT session is rejected |
| `skills/3d-illustrations/SKILL.md` | `1qBNknz0…` | full | Optional art guidance only. Not mandatory |
| `skills/gemini-video/SKILL.md` | `1t9pm6L8…` | full | Honesty rules adopted (keep the watermark, mood is not proof). Automation rejected |
| `scripts/publish-skill.sh` | `1LkKuLxfZRuQjRj-pBLKq2cdwk7nqGLXH` | full | Adopted principle: **never force-push** |
| `docs/images/*.jpg` (4 images) | `11QZZLkJ…` etc. | listed | Not imported (screenshots of another project) |

**Prompt-injection / unsafe-instruction scan:** no file attempted to address this auditor. The following were flagged as **unsafe for adoption** and are not carried into any playbook:
- driving the user's signed-in Chrome sessions (grok.com, chatgpt.com, gemini.google.com);
- a Stop hook that blocks the session from ending;
- an autopilot "no permission questions" policy;
- a hardcoded third-party copyright line (`Copyright (c) 2026 Nivesh Gajengi`).

## 2. Upstream facts verified (GitHub / npm, 2026-12-04)

| Claim in the directive | Verified | Evidence |
|---|---|---|
| solana-dev-skill, "July 2026 best practices" | ⚠️ Newer exists. Baselined on **v2.9.0 (2026-12-03)**, which supersedes July | GitHub releases |
| Anchor 1.2.x default | ✅ latest `v1.2.2` (2026-10-28). The skill's tested row is 1.2.1. Repo now at `otter-sec/anchor` | GitHub releases, compatibility-matrix.md |
| `@solana/kit` plugin clients, tx v1 (SIMD-0385) | ✅ kit 8.6.0. v1 is the default for new code via `transactionConfig: { version: 1 }` | npm, SKILL.md §1 |
| `@solana/kit-plugin-wallet` + `@solana/react` | ✅ 0.23.0 / 8.6.0 | npm |
| Codama | ✅ codama 1.11.0, @codama/renderers-js 2.9.1 | npm |
| Pinocchio | ✅ 0.12.0 | GitHub |
| LiteSVM / Mollusk / Surfpool | ✅ litesvm 0.18.3 (Rust), 1.6.3 (npm); mollusk 0.18.1 (matrix-tested 0.16.2); surfpool 1.9.0 (repo now `solana-foundation/surfpool`) | GitHub, npm |
| Pyth fail-closed checks | ✅ `pyth-solana-receiver-sdk` 2.0.0: `get_price_no_older_than(&Clock, max_age, &feed_id)` enforces Full verification; `Price { price, conf, exponent, publish_time }`. Depends on anchor-lang 1.0.2 (semver-compatible with 1.2.x). `StaleOracleRefused` / `WideConfidenceRefused` are **our** error codes, not SDK names | pyth-crosschain source |
| Post-CPI reload, checked math, Token-2022 safety | ✅ solana-dev-skill `security.md` §"Stale Account State Around CPIs", §Arithmetic, §"Token-2022 Extension Security" | security.md |

## 3. Conflicts found and how they were resolved

| # | Conflict | Resolution |
|---|---|---|
| C-01 | `to audit.txt`: "latest stable Anchor (currently 0.32.1)", `anchor-spl = "0.32.1"` | **Superseded** by Anchor 1.2.x (verified). The "use latest stable, prefer updating over rollback" rule is kept |
| C-02 | `to audit.txt`: Node `node:test` + tsx. Directive: vitest | **vitest** is the gate runner (directive, plus solana-dev-skill's Surfpool example uses vitest). Kept from the audit: `test` not `it`, real tests only |
| C-03 | `to audit.txt`: avoid `tsconfig.json`. Directive Gate 1: `tsc --noEmit` | `tsconfig.json` is **required**. Per the audit rule, state at its top why it exists (the type gate plus Next.js) |
| C-04 | `to audit.txt`: prefer Solana Kite (`getPDAAndBump`). Upstream: Kit 8 plugin clients | **Kit 8 plugin clients** are the default (upstream). PDAs come from Codama helpers or `getProgramDerivedAddress`. Kite is optional and must not be mixed into one module |
| C-05 | `to audit.txt`: say "Token Extensions Program", not "Token 2022". Directive and upstream say Token-2022 | Prose: "Token Extensions Program (Token-2022)". Code identifiers are unchanged |
| C-06 | orchestrate: "No permission questions", autopilot | **Rejected for deploys, mainnet, signing and making things public.** Gate 4 plus upstream W009 (never sign or send without explicit approval) win. Autopilot stays fine for local, reversible work |
| C-07 | orchestrate / judge-skill: deadlines in IST | Use UTC plus the team's local time (MYT, UTC+8) |
| C-08 | `to audit.txt`: "don't state what works" vs the directive's "What Is Real With Receipts" | Compatible: receipts are evidence, not meta-claims. Ban "complete implementation" phrasing, and require receipt links |
| C-09 | Upstream security.md uses `space = 8 + Data::LEN` in examples | Stricter audit rule adopted: `DISCRIMINATOR.len() + INIT_SPACE`, no magic numbers |
| C-10 | Transaction v1 default vs wallets that don't support it; `@anchor-lang/core` 1.x–1.2.1 can't read v1 | Gate on `supportedTransactionVersions.has(1)`, with an explicit v0 fallback or an upgrade prompt. Use Codama clients, not `@anchor-lang/core`, for tx building |
| C-11 | "1-tap Kill Switch" vs W009 "show the summary and wait for confirmation" | The summary is **pre-rendered persistently**. One tap opens the wallet, and the wallet signature is the confirmation. Close-only; works while paused or stale |
| C-12 | Brandable Japanese/Greek/Korean names, "one chain per project" (orchestrate) | One chain (Solana) is adopted. Naming convention is optional, not mandatory |

## 4. Output → tray mapping

| Playbook | Tray | Main sources |
|---|---|---|
| `SKILL_PROTOCOL_SOLANA.md` | 1 | to audit.txt (Rust/TS/naming/space/PDA), upstream (Anchor 1.2, Kit 8, v1, security, testing), Pyth SDK, round0 brief, codex-brief |
| `SKILL_TERMINAL_UX.md` | 2 | upstream frontend.md and kit/react.md, dribbble-frontend, round1 brief, chatgpt-assets/3d honesty rules |
| `SKILL_RELEASE_QA_GATE.md` | 3 | judge-skill and briefs, idea-judge, orchestrate gates and RULES, publish-skill.sh, to audit.txt README rules |
| `skills-manifest.json` | all | SHA-256 per playbook, Drive file IDs, folder IDs, version pins |

## 5. Repo guard initialised (`bitfarmnetwork/fariztiger`)

- `vercel.json` → `"git": { "deploymentEnabled": false }`
- `scripts/vercel-gate.mjs`:
  - Gate 0: integrity;
  - Gate 1: `tsc --noEmit`;
  - Gate 2: vitest plus `anchor build` plus `cargo test`;
  - Gate 3: `next build`;
  - Gate 4: committed approval plus TTY confirmation.

  Every gate fails closed.
- `governance/approvals/`: human-only approval records.
- Gate self-test, 2026-12-04:
  - The empty repo gives `BLOCKED` at Gates 0–3 (expected).
  - A fixture project passed Gates 0–1, and the vitest JSON parsing passed (1/1).
  - Injected `test.skip`, `expect(true).toBe(true)` and a runtime fixtures import were all caught by Gate 0.
  - Gate 4 refused a non-TTY session, code changed after approval, a malformed approval, a dirty tree, and path-traversal milestone names.
  - The interactive TTY success path (and the actual `vercel deploy --prod`) is **untested**. It needs a human terminal plus a fully passing project.

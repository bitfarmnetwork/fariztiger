# Tray 1 → Tray 3 Intake Audit — 2026-12-04

Source: Dropbox `/Hackathon_Backup/` (shared folder `14215764209`), mirrored to Drive `01_TRAY1_PROTOCOL/`.
Auditor: Tray 3 (Release QA Gate). Method: local hash checks, unpack, Gate 0–2 of `scripts/vercel-gate.mjs`.

## 1. Artifact integrity

| File | Bytes | SHA-256 | Result |
|---|---:|---|---|
| `api-contract.json` | 30646 | `02391fecea5078fc848fe65a714f764db96e1b7f88bf769ad903c0bed2cc6734` | matches brief; **byte-identical to the 16:11Z Drive copy** (md5 `ebc50f62…`) — contract unchanged |
| `aegis-protocol-tray1-complete-20261204.tar.gz` | 217950 | `f66517264e3502f00c1ca56c8c147d47551c83727e8faccf08ce914d4f2ec594` | matches brief |
| `devnet-receipts.json` | 21701 | `650efb6357c5cf29e7706ea10e75b752dba805c15ddd783260c8af5fa6080a10` | matches brief |
| `tray1.complete.json` | 2874 | `f3e18c0424052b898c64c08c438ebcc49b2dcd9711fa4ae73933cbfa7a0de926` | matches brief |
| `aegis-protocol-backup-20261204.tar.gz` | 129489 | `e9897f51bfb6ed42e382b6d44098fdf3b7374f3b77f4b7ce78bd0bfa06e08694` | 5th file (no digest in brief); identical to existing Drive copy |

All 5 also match Dropbox's server `content_hash`. Internal chain verified: tarball's contract / receipts /
manifest are byte-identical to the standalone files; `target/deploy/aegis_guard.so` sha256 = `5c707d3a…`
(209160 B) and `target/idl/aegis_guard.json` sha256 = `b46ee74a…` both equal the values in `tray1.complete.json`.

## 2. Contract: `emergency_close_position`

**ABSENT.** Contract v1.0.0 still exposes exactly 6 instructions (`initialize_mandate`,
`open_guarded_position`, `trigger_ember_guard_or_hedge`, `kill_switch_revoke`, `set_pause`,
`update_oracle_bounds`). No program source, IDL entry, generated client or test mentions it.
The `SKILL_TERMINAL_UX` §5 owner "Close all" path that works while the oracle is stale therefore has
**no on-chain instruction** to call. Open decision for the human owner (unchanged since previous audit).

## 3. Devnet receipts (19)

Verified offline: 19 unique signatures, each base58 → 64 bytes; slots strictly increasing
(529453220 → 529458897, 17:06:06Z → 17:28:48Z); every `explorer` link targets `?cluster=devnet` and
embeds its own signature; every proof `status=confirmed`; `expect` = `observed` for all 19; recorded logs
invoke `HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E` and refusals carry their exact Anchor code
(6001, 6002, 6004, 6005×2, 6010, 6012). Deploy signature decodes to 64 bytes.

**NOT verified on-chain by Tray 3**: the audit sandbox cannot reach `api.devnet.solana.com`.
Re-verify from a networked machine: `npx tsx scripts/prove-devnet.ts --verify`, or open the 19
Solscan links in `01_TRAY1_PROTOCOL/README.md`.

## 4. Gate 0–2 (unified repo, clean `npm ci`, no `target/`)

| Gate | Result | Detail |
|---|---|---|
| 0 Integrity | PASS | no skip/only/todo, no placeholder asserts, no `#[ignore]` |
| 1 Types | PASS | `tsc --noEmit` exit 0 |
| 2 Tests | **FAIL (environmental, honest)** | vitest 48/53 — 3 LiteSVM fail (`aegis_guard.so` not built: no `anchor` here), 2 integration fail (`deployer keypair missing`); `anchor build` / `cargo test` = ENOENT |
| 2 (supplementary) | PASS | with Tray 1's prebuilt `.so` (sha `5c707d3a…`) via `AEGIS_PROGRAM_SO`: **51/51 unit incl. 3 LiteSVM** against the real binary |

Rust suites (31: guard_flow 7, negative_suite 16, property_math 8) are claimed by Tray 1 but could not be
executed here (no cargo). Gate 2 must be re-run on a machine with Anchor 1.2.1 + Rust.

## 5. Defects found / fixed at intake

| # | Finding | Action |
|---|---|---|
| D1 | `npm ci` ERESOLVE: `@types/node ^20.19` vs vitest 5.1.2 peer `^22 \|\| >=24` (reported last audit, still present) | **Fixed**: `@types/node ^22.12.0` (satisfies vite + vitest), lockfile regenerated → 22.20.7 |
| D2 | Tarball ships `target/deploy/aegis_guard-keypair.json` (program-id keypair for `HTVmc9oL…`); repo `.gitignore` rule `*.keypair.json` did not match the hyphenated name | `target/` never copied; added `*-keypair.json` rule. Keypair remains inside the tarball on Dropbox/Drive — restrict access |
| D3 | Gate 2 ran vitest before `anchor build`, so LiteSVM would test a stale/missing `.so` | **Fixed**: program build/tests run first |
| D4 | Contract `program.idl` points at `01_TRAY1_PROTOCOL/idl/aegis_guard.json`, which did not exist | **Fixed**: copied from `target/idl/` (sha `b46ee74a…`, = `idlSha256`) |
| D5 | `tray1.complete.json.idempotency.programIdFrozen` = `HTVmc9JpJk1tJHvM7J6GgJ3oX5pBqT1sQ3rU5vW7xY9z` ≠ real program id | Open — Tray 1 to correct (metadata only; `health.programId`, `declare_id!`, receipts all agree on `HTVmc9oL…`) |
| D6 | Integration test requires `~/.aegis/keys/devnet-deployer.json` even in verify mode, so nobody without the deployer secret can re-verify receipts | Open — Tray 1: verify mode should be read-only RPC, keyless |
| D7 | `gitDirty: true`, `gitCommit d266fe2` not in this repository | Informational — receipts were produced from an unpublished tree |
| D8 | `emergency_close_position` absent (see §2) | Open — owner decision |

---

# v1.0.1 intake — 2026-12-04 (≈21:35Z)

Source: Dropbox `/Hackathon_Backup/` (files updated 21:08Z). No expected digests were supplied by the
operator, so integrity is checked three ways: Dropbox `content_hash` (server-side) ↔ local SHA-256 ↔
the digests Tray 1 recorded inside `tray1.complete.json`.

## 6. Artifact integrity (v1.0.1)

| File | Bytes | SHA-256 | Dropbox content_hash | Internal cross-ref |
|---|---:|---|---|---|
| `aegis-protocol-v1.0.1.tar.gz` | 250907 | `38b7c9c6023dba0dec47f9c099983ecbd5facec688a3bb8e5dee1d71dbbc319e` | match | — |
| `api-contract.json` | 38817 | `27fef3138b03f2a790d9a3704ea43096ba88051bed350bcad1d68487f6293be8` | match | = `health.apiContractSha256`; byte-identical to copy in tarball |
| `devnet-receipts.json` | 29993 | `5016835f4e96225f7b1de24ea72eac9f69c72bd542f71a3b9780af5a575f3050` | match | = `health.receiptsSha256`; byte-identical to copy in tarball |
| `tray1.complete.json` | 3719 | `fa10ead465f881efd57a4eece31763589c7b842008a92acce534be7addf9b6e3` | match | byte-identical to copy in tarball |
| tarball `target/deploy/aegis_guard.so` | 252176 | `99d90efbc37e41d31a2ac61f2b90f5769f1dc314ddc28709b1111cb99407fb6c` | — | = `health.programSoSha256` (**not committed**) |
| tarball `target/idl/aegis_guard.json` | — | `3c575eca43764db61e43068ab7305463bd02f8ff72b6857a6fce3c91e4d299e8` | — | = `idlSha256` (receipts + manifest); copied to `01_TRAY1_PROTOCOL/idl/` |

**Keypair:** the tarball again ships `target/deploy/aegis_guard-keypair.json` (program-id keypair).
Excluded from the repo with the whole `target/` tree. The tarball's own `.gitignore` still does **not**
ignore `*-keypair.json` — the repo `.gitignore` (which does) was kept.

## 7. Contract v1.0.1

- `contractVersion` 1.0.1, 9 instructions: the 6 of v1.0.0 + `emergency_close_position`,
  `open_binary_hedge`, `settle_binary_hedge`. All 9 Anchor discriminators recomputed
  (`sha256("global:<name>")[..8]`) — all match.
- `emergency_close_position(position_id: u64)`, accounts `owner` (signer, writable), `mandate`
  (read-only, seed source only), `position` (`close = owner`, `has_one = owner` → 6013, seeds → 2006).
  No `PriceUpdateV2` account in the layout (confirmed in `programs/aegis-guard/src/instructions/emergency_close_position.rs`);
  allowed while paused / after kill switch. **D8 closed.**

## 8. Devnet receipts (26)

- 26 proofs, 26 unique signatures, every signature and the deploy signature decode to 64 bytes,
  all `status: confirmed`, slots non-decreasing, every explorer link `?cluster=devnet` and contains its signature.
- Every proof's logs contain `Program HTVmc9oL… invoke`; successes log `… success`; expected refusals
  log the exact `Error Number` (6001, 6004, 6014 new in v1.0.1). 0 inconsistencies.
- The 19 v1.0.0 proofs are preserved **byte-for-byte**; 7 new: `emergency_close_position`,
  `open_binary_hedge`, `open_binary_hedge_second`, `settle_before_expiry_refused` (6014),
  `settle_feed_mismatch_refused` (6004), `settle_stale_refused` (6001), `settle_after_expiry`
  (slots 529512206–529512472, 21:02:10Z–21:03:14Z).
- **Not verified on-chain from Tray 3** — Devnet RPC is unreachable from this sandbox. Structural +
  log consistency only. Anyone with network access can confirm with `getTransaction` per signature.

## 9. Gates (v1.0.1 merged into the unified repo, clean `npm ci`, no `target/`)

| Gate | Result |
|---|---|
| 0 Integrity | PASS (12 test files, no findings) |
| 1 Types | PASS (`tsc --noEmit` 0 errors) |
| 2 Tests | FAIL — environmental: vitest 51/56; 3 LiteSVM (no locally built `.so`; `anchor`/`cargo` absent) + 2 Devnet integration (no RPC / no deployer key). With `AEGIS_PROGRAM_SO` = shipped v1.0.1 `.so`: **unit 54/54 PASS** (matches manifest `unit.pass: 54`). Rust 39 (incl. new `binary_exit_suite` 8) not run here. |
| 3 Build | FAIL — no frontend in repo yet (Tray 2 bundle not merged) |
| 4 Human approval | NOT_RUN — no deploy; `vercel.json` `git.deploymentEnabled: false` unchanged |

Note: LiteSVM vitest coverage is still the original 3 scenarios; the new instructions are covered by
the Rust `binary_exit_suite` and by Devnet receipts only.

## 10. Defect status after v1.0.1

| ID | v1.0.1 status |
|---|---|
| D1 `@types/node` ERESOLVE | **Regressed in tarball** (`^20.19.0` again). Repo keeps `^22.12.0` + lockfile; `package.json`/lock otherwise identical, so they were not overwritten. |
| D2 gate ordering | Fixed in repo (`scripts/vercel-gate.mjs` is repo-only, untouched). |
| D3 IDL path | **Regressed in tarball** (contract points at `01_TRAY1_PROTOCOL/idl/aegis_guard.json`, not shipped). Re-copied from `target/idl/` (sha matches). |
| D4 keypair ignore | **Regressed in tarball** `.gitignore`. Repo rule kept. |
| D5 `programIdFrozen` | **Closed** — now `HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E`, `programIdIsDeclareId: true`. |
| D6 verify mode needs deployer key | **Open** — `scripts/prove-devnet.ts` still reads `AEGIS_DEPLOYER_KEYPAIR` before the verify branch. |
| D7 provenance | **Open** — `gitDirty: true`, commit `0916561b…` not published. |
| D8 `emergency_close_position` | **Closed** (see §7). |
| Keypair in Dropbox/Drive tarballs | **Open** — v1.0.1 tarball also contains it; rotate or treat as public. |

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

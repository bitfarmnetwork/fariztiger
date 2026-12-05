# Tray 2 → Tray 3 Intake Audit — 2026-12-04 (≈00:30Z Dec 5 / 08:30 MYT)

Source: Dropbox `/Hackathon_Backup/tray2/` (shared folder `14215764209`), files updated 23:14–23:15Z.
Auditor: Tray 3 (Release QA Gate). Method: hash checks, unpack, secret scan, merge into the unified repo, `scripts/vercel-gate.mjs` Gates 0–3.

## 1. Artifact integrity

| File | Bytes | SHA-256 (local) | Dropbox content_hash | Manifest cross-ref |
|---|---:|---|---|---|
| `aegis-frontend-bundle.tar.gz` | 660170 | `11c8bd049ebb1519a79054f794653f5e8e8c2b51dbaadb9c8c87c1d51d8925e8` | match | = `tray2.complete.json` `bundle.sha256` |
| `tray2.complete.json` | 10727 | `7ee7644dc051d26dc9d241fece7cb6d98d35a474771d837f1f05af960e79ce7b` | match | — |

Upstream pins inside the bundle all equal the Tray 1 v1.0.1 artifacts already on `main`:

| Bundle file | SHA-256 | Repo counterpart |
|---|---|---|
| `governance/api-contract.json` | `27fef313…` | `00_GOVERNANCE/api-contract.json` |
| `protocol/idl/aegis_guard.json` | `3c575eca…` | `01_TRAY1_PROTOCOL/idl/aegis_guard.json` |
| `apps/web/public/devnet-receipts.json` | `5016835f…` | `01_TRAY1_PROTOCOL/devnet-receipts.json` |
| `verification/program/aegis_guard.so` | `99d90efb…` | `tray1.complete.json` `programSoSha256` |
| `protocol/source/aegis-guard/` | — | byte-identical to `programs/aegis-guard/` |
| `packages/sdk/src/` | — | byte-identical to repo SDK |

## 2. Secrets scan

- **No** `*keypair*`, `id.json`, `*.pem` or `.key` files; no 64-byte secret arrays; no token, private-key or credential-bearing RPC patterns.
- `apps/web/.env.production`, `apps/web/.env.development` and `.env.example` hold only `NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com`, `NEXT_PUBLIC_CLUSTER=devnet` and `NEXT_PUBLIC_PROGRAM_ID=HTVmc9oL…`. These are public. The two app env files are committed through an explicit `.gitignore` exception, because `Terminal.tsx` gates live actions on them.
- `tray2.complete.json` `security.keypairsExcluded: true` is consistent with the scan.

## 3. Integration decisions

| Area | Decision |
|---|---|
| Layout | `apps/web/` and `packages/sdk/tsconfig.build.json` added. Tray 2 tests stay at `tests/*.test.{ts,tsx}`, beside Tray 1's `tests/unit`/`tests/integration`. Tray 2 `README.md`, `HANDOFF.md`, `DESIGN.md` → `apps/web/` |
| Duplicates | Not imported: `protocol/source` and `protocol/idl` (identical), `governance/api-contract.json` (identical), `packages/sdk/src` (identical), `skills/*` (identical), `packages/sdk/lib` (build output). 6 import paths repointed to `00_GOVERNANCE/` and `01_TRAY1_PROTOCOL/idl/`, giving one source of truth |
| Not imported | `skills-lock.json`: it references `.agents/skills/impeccable`, which is not shipped |
| `package.json` | Union of both trays: workspaces `apps/web` + `packages/*`. `postinstall` builds the SDK, so `npm ci` alone makes Gates 1–3 runnable. engines `node >=22.12` (`.nvmrc` 24). The `@types/node ^22.12.0` fix is kept. `vercel` CLI `68.6.0` added as a devDependency, because Gate 4 calls `npx --no-install vercel` |
| TypeScript | `tsconfig.json` = Tray 1 protocol (NodeNext, strict extras), with tests narrowed to `tests/unit`/`tests/integration`. `tsconfig.web.json` = Tray 2's validated config (bundler, JSX), which `apps/web` and the SDK build extend |
| Vitest | One config, two projects: `protocol` (node) and `web` (jsdom, automatic JSX). The Node-20 `groupBy` polyfill was dropped, since Node ≥22 has it natively |
| Devnet integration suite | Moved to `vitest.integration.config.ts` (`npm run test:integration`). It needs RPC and the deployer key, and rewrites the committed receipts file, so it cannot be part of a hermetic gate. **This is a gate-scope change and is disclosed here and in the README** |
| LiteSVM binary | Fresh `target/deploy/aegis_guard.so` if present, otherwise the committed `verification/program/aegis_guard.so`. The new `tests/unit/release-artifacts.test.ts` pins `.so`, IDL, contract and receipts (both copies) to `tray1.complete.json` |
| Gate script | Gate 0 mock-as-live scan now covers `apps/web/{app,src}` and `packages/sdk/src`; it previously scanned only top-level `app/` and `src/`. Gate 1 checks both tsconfig projects. Gate 3 runs `next build apps/web` |
| `.gitignore` | Adds `packages/sdk/lib/`, `*.tsbuildinfo`, Playwright output, and `!verification/**/*.log`, so the evidence logs are not silently dropped by `*.log` |

## 4. Results (this sandbox, clean `npm install`, no `target/`)

| Gate | Result |
|---|---|
| 0 Integrity | PASS: 28 test files, no findings |
| 1 Types | PASS: `tsconfig.json` + `tsconfig.web.json`, 0 errors |
| 2 Tests | Vitest **145/145 PASS**, 0 skipped: protocol 58 (54 Tray 1 + 4 artifact pins) and web 87 (= Tray 2's claimed 87; 14 run the real SBF). **FAIL overall** because `anchor build`/`cargo test` cannot run: no Rust toolchain, and crates.io and static.rust-lang.org are unreachable from the sandbox. The 39 Rust tests are Tray 1-reported only |
| 3 Build | PASS: `next build apps/web` (Next 16.5.0), routes `/`, `/api/{binary,pyth,pyth/stream,receipts,state}` |
| 4 Approval | NOT_RUN: human-only |

The worktree stays clean after Gates 0–3: `.next/`, `.gate/` and `packages/sdk/lib/` are ignored, and `next build` leaves `apps/web/tsconfig.json` and `next-env.d.ts` unchanged.

## 5. Receipts cross-check

`verification/layout-lock/receipts-rpc.json` (Tray 2, checked 2026-12-04T23:14:06Z) lists the same 26 name/signature pairs, in the same order, as `01_TRAY1_PROTOCOL/devnet-receipts.json`:
- All 26 are `verified: true`, `rpc_verified`.
- The observed outcomes equal the expected ones: 16 successes, plus 10 refusals with exact codes 6001, 6002, 6004, 6005, 6010, 6012 and 6014.
- The deploy signature is identical.

Tray 3 could not repeat the RPC check, because Devnet RPC is unreachable from the sandbox.

## 6. Open items carried to release

- Tray 1 **D6** (verify mode needs the deployer key) and **D7** (unpublished commit `0916561b`, `gitDirty`) are still open.
- The Tray 1 tarballs on Dropbox and Drive still contain the program-id keypair. The program is already deployed, so that key no longer controls upgrades (the upgrade authority is a separate key). It should still be treated as public.
- Tray 2 `knownLimitations`:
  - no signed end-to-end test with a user wallet;
  - no Playwright run and no PNGs;
  - no full accessibility or security audit;
  - no deployed ProgramData hash comparison;
  - binary losses forfeit the stake, a failed settlement can lock the stake, and binary rent is unreclaimed.
- **Vercel project setup is not done.** No `fariztiger` project exists in team `team_3AOOYjXKXTql7Ocpb15AH3cJ`. At first `vercel deploy`, the owner must link or create the project with **Root Directory `apps/web`**.
- `LICENSE` file: `package.json` declares Apache-2.0, but there is no LICENSE file in the repo.

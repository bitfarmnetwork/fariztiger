# fariztiger

> The product README (Purpose, What Is Real With Receipts, Truth Boundary, …) comes at release. Its required
> structure is in [`skills/SKILL_RELEASE_QA_GATE.md` §3](skills/SKILL_RELEASE_QA_GATE.md).

## Workspace governance (Phase 0)

| Tray | Mandatory playbook | Drive outbox |
|---|---|---|
| 1 · Protocol (Anchor 1.2.x, Pyth, Kit SDK, tests, Devnet receipts) | [`skills/SKILL_PROTOCOL_SOLANA.md`](skills/SKILL_PROTOCOL_SOLANA.md) | `01_TRAY1_PROTOCOL` |
| 2 · Terminal UX (wallet, max-loss, shock sim, stale banner, kill switch) | [`skills/SKILL_TERMINAL_UX.md`](skills/SKILL_TERMINAL_UX.md) | `02_TRAY2_FRONTEND` |
| 3 · Release / QA / Vercel gate | [`skills/SKILL_RELEASE_QA_GATE.md`](skills/SKILL_RELEASE_QA_GATE.md) | `03_TRAY3_RELEASE_OUTBOX` |

- [`skills/skills-manifest.json`](skills/skills-manifest.json) holds the SHA-256 digests, the Drive file and folder IDs, and the version pins. Verify with `sha256sum skills/SKILL_*.md`.
- [`governance/SKILL_AUDIT_REPORT.md`](governance/SKILL_AUDIT_REPORT.md) records what was taken from `Review/`, what was rejected, and the conflicts resolved.
- Deploys:
  - `vercel.json` disables git auto-deploys.
  - Run `node scripts/vercel-gate.mjs` (Gates 0–3).
  - A production deploy needs a human-committed `governance/approvals/<milestone>.json` and an interactive confirmation (Gate 4).

## Tray 1 protocol (intake 2026-12-04, updated to v1.0.1)

| Path | What |
|---|---|
| `programs/aegis-guard/` | Anchor 1.2.1 guard program, Devnet id `HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E` |
| `packages/sdk/` | `@solana/kit` SDK + Codama-generated client (Tray 2 imports this) |
| `00_GOVERNANCE/api-contract.json` | Tray 1 ↔ Tray 2 contract v1.0.1 (9 instructions incl. `emergency_close_position`, binary hedge) |
| `01_TRAY1_PROTOCOL/` | Devnet receipts (26), `tray1.complete.json`, IDL, protocol README |
| `tests/`, `programs/aegis-guard/tests/` | vitest unit/LiteSVM + Devnet integration; Rust suites |

- `npm ci && npm run typecheck && npm run test:unit` works offline.
- LiteSVM needs `anchor build` first, or point `AEGIS_PROGRAM_SO` at a built `.so`.
- Intake findings and open defects: [`governance/TRAY1_INTAKE_AUDIT.md`](governance/TRAY1_INTAKE_AUDIT.md).

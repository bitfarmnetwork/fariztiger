# AEGIS-PERP Tray 1 — Solana guard program + kit SDK

Anchor 1.2.1 / Agave 4.1.2 / Rust 1.100.1 — npm-only toolchain (kit 8.x, Codama 1.11,
vitest 5, LiteSVM rust 0.18.3 + npm 1.6.3). Web3.js v1, @coral-xyz/anchor TS, bs58,
wallet-adapter are banned by the gate and absent from this tree.

## On-chain (Solana Devnet)

- **Program**: `HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E` (executable, `.so` sha256 in `tray1.complete.json`)
- **Deploy signature**: `j65Ga9GUrRcdnNuka6E4dkCWkQ7VULW4jWji7nC8cN1jt4Mw6jtxEQk3ZveZ5GiFmXNct8QT7MPexB12tsRQiWN`
- **Mandate PDA**: `E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX` — **revoked** (terminal kill switch)
- **Oracle**: Pyth Hermes SOL/USD `ef0d8b6f…0b56d` — real `PriceUpdateV2` accounts discovered on-chain
  (Full verification level, ≤1 h old); refusals use genuinely stale / wrong-feed / wide-conf accounts.

## Devnet proof receipts (19 confirmed, status `complete`)

Every row is a signature re-fetched with `getTransaction` (never fabricated); refusal rows carry
the actual on-chain Anchor error code.

| proof | outcome | explorer |
|---|---|---|
| `initialize_mandate` | success ✅ | [4yKugh2vq7SFJiTT…](https://solscan.io/tx/4yKugh2vq7SFJiTTC7JhuMFu6VzQg4XZN5FFGP5dQX5od3Nqfw8YfSBeL5CLuEqkzBUKKinVd32rhteZgDqfBnZ2?cluster=devnet) |
| `update_oracle_bounds_wide_window` | success ✅ | [4UzUqGhvSaQrMmBP…](https://solscan.io/tx/4UzUqGhvSaQrMmBPQWw6i4XbxemvNTXK8b3G6JaXkG8CKyivYsdes6WzBVHCXEy1v5mPEMibLeC5zKcg9FHuAhdP?cluster=devnet) |
| `open_guarded_position` | success ✅ | [4rfszVbdGEc9CGS7…](https://solscan.io/tx/4rfszVbdGEc9CGS74X9PGLMve6EkGdBHnztMqZLJjYjHmYcQpCvYvfrHcnT5LgXjANE7Rf6xtS6MtLg9GUw7e6UD?cluster=devnet) |
| `trigger_observe` | success ✅ | [ZTk2r4iBiRQ2eCdi…](https://solscan.io/tx/ZTk2r4iBiRQ2eCdi5zeP1rqv1rrdEiyfqLkVBPZmkVvqNjcFQnsbYvwT8dqnd2T1D9JFo6hfnuGGFXsQtS4ho26?cluster=devnet) |
| `trigger_observe_again` | success ✅ | [5ier1y93FJ2wnVwH…](https://solscan.io/tx/5ier1y93FJ2wnVwH2oqqxq68iuikw6QfqDUbEWzE1186PBc4g1WZPqy4WSwPvfAi7qfLnwp9DNDdCpYo5dcpN2yU?cluster=devnet) |
| `trigger_stale_refused` | refused `6001` StaleOracleRefused | [36WFdpPE6N9xdxHH…](https://solscan.io/tx/36WFdpPE6N9xdxHH28yAf9SiyLwkHMkknEvmpzqmE561eCnRP52Aj9X6cKWwww4DUfvNskSaWsnwFALcW47ea8CT?cluster=devnet) |
| `trigger_feed_mismatch_refused` | refused `6004` OracleFeedMismatch | [fPjdfkyU4fM4xhLp…](https://solscan.io/tx/fPjdfkyU4fM4xhLprwGUxUEN66JDxRcnmeGJ21WLMJcZeEPW9tZa4CrFuzETjerDZPRz8vLZL3rWuPK3WtmP5UB?cluster=devnet) |
| `update_oracle_bounds_tight_conf` | success ✅ | [3m15dDDmqepTmH9H…](https://solscan.io/tx/3m15dDDmqepTmH9H8AJYbCdsYRPDF33we1g56qk81t9CieRnKxDqVof52ua5NCeZVw5BSin4oESPBsP3ND5NWB8j?cluster=devnet) |
| `trigger_wide_confidence_refused` | refused `6002` WideConfidenceRefused | [2fzDTUb3WpqSNPA7…](https://solscan.io/tx/2fzDTUb3WpqSNPA7vpZ1JSEWNv3KZ8axQCBnPNVX4d5n9TAjMH4tz1ZPjsGbMh6eka1ipRZmhVaiLvWHBDkCXu7P?cluster=devnet) |
| `open_guarded_position_for_stop` | success ✅ | [3znETyJwjYzTHpEb…](https://solscan.io/tx/3znETyJwjYzTHpEbeMvyPJ8Za4AQ8HtpbyjGyN6XjPQGnMrkp3vgDb1wb8Bh8hLEL2NFzYsgTVntFAEZ2ycBbghm?cluster=devnet) |
| `update_oracle_bounds_restore` | success ✅ | [3mmFx1REFCF1bG9c…](https://solscan.io/tx/3mmFx1REFCF1bG9cWwW99QG2j4GvJsHZ8B57hNEvAQH2Q7dg2ocD2Nyv7816Fhve5ykXpBrkXwubvYRXEon1GdBy?cluster=devnet) |
| `trigger_protective_stop` | success ✅ | [24bLWL8QgcAj7fF4…](https://solscan.io/tx/24bLWL8QgcAj7fF48KJAnw6F3JGruHxUo88dg1b2Ki1o8HvRxo7BsenBpQ937LMnUNdGnNsZABKGrwwvrV6oHPq9?cluster=devnet) |
| `trigger_position_not_active_refused` | refused `6010` PositionNotActive | [28SxdEmRbfCcpmXq…](https://solscan.io/tx/28SxdEmRbfCcpmXqoyvTdW7ntnQrTmEape5d16tMb7HgXLcdff7RMvQmHLFHH2WqHN6MVqER4HRi79bRRH5umgJE?cluster=devnet) |
| `set_pause_on` | success ✅ | [5N8KERHRFS5bUVZN…](https://solscan.io/tx/5N8KERHRFS5bUVZNp94sZZwgstn3mLmBuvPrkvbVEMKn46g9tMbcs21RQfbvnES1FREp2CwRNwkvsy8nF72Sfnzj?cluster=devnet) |
| `open_while_paused_refused` | refused `6005` ProtocolHalted | [4BwJGmUxkLS3xaAq…](https://solscan.io/tx/4BwJGmUxkLS3xaAqmyHMy879MoCAQAvJqK3awUgRzarfuibryVjd3rt9ShB358AWMFMwqSJwvFcZvudFv4sjUQZx?cluster=devnet) |
| `set_pause_off` | success ✅ | [36fKUB79DcTLSEsW…](https://solscan.io/tx/36fKUB79DcTLSEsWAqwiHqSvGJtfnG3oS4wX2P4onAim51XaP1MfNZ3iNk3S2RjzFebTtC5W5LYdjVq9TCzocd2D?cluster=devnet) |
| `kill_switch_revoke` | success ✅ | [5g2K4mxexbsit5wC…](https://solscan.io/tx/5g2K4mxexbsit5wCENc4BEj9qeFL3bymZLasjiyzrZFx9SpGkEgG9fL12Au9WvPnNYALz3ML8iGrZt4xHJ17ydxY?cluster=devnet) |
| `open_after_revoke_refused` | refused `6005` ProtocolHalted | [5T4tmyGMysupbv3f…](https://solscan.io/tx/5T4tmyGMysupbv3fGJtfoUYmBRrTCAbSLebA85KWbpZrhBVEvmWcYcafnSZGGMgZ8HYXQPK5a19AS4VCfxow7eY3?cluster=devnet) |
| `set_pause_after_revoke_refused` | refused `6012` AlreadyRevoked | [4DdTcEM8GK5nyev9…](https://solscan.io/tx/4DdTcEM8GK5nyev9Lr6Ah5g5zqdEGjiDESrVrpmf4XibPZTy1UFp4g4KJYbhRbmFgBqzQkszrCaN9oZ1qi96XZ27?cluster=devnet) |

Re-verify any time (reads the chain, rewrites receipts only with re-confirmed data):

```bash
npx tsx scripts/prove-devnet.ts --verify   # or: AEGIS_DEPLOY_SIG=<sig> npx tsx scripts/prove-devnet.ts
npm test                                   # 51 unit + 2 integration (integration re-verifies every signature)
```

## Layout

- `programs/aegis-guard/src/` — the guard: `initialize_mandate`, `open_guarded_position`,
  `trigger_ember_guard_or_hedge`, `kill_switch_revoke`, `set_pause`, `update_oracle_bounds`.
  Refusal order: oracle read (6001/6002/6004) → PositionNotActive (6010) → stop-first →
  hedge (≥750 bps) → observe; pause/kill block opens (6005) and admin ops after revoke (6012).
- `packages/sdk/src/` — Codama-generated client + hand-written math/errors/pdas/oracle/shock.
- `tests/` — Rust `guard_flow` (7) + `negative_suite` (16, exact codes) + `property_math` (8);
  TS `unit` (51); `integration/devnet.test.ts` (run-or-verify + second-pass re-verification).
- `00_GOVERNANCE/api-contract.json` — generated from the real sources.
- `01_TRAY1_PROTOCOL/tray1.complete.json` — health/idempotency manifest (receipts sha256,
  program id, deploy sig, git commit, test counts).

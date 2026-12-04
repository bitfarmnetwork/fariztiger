#!/usr/bin/env node
/**
 * Generates 00_GOVERNANCE/api-contract.json — the shared Tray 1 → Tray 2/3
 * contract. Embeds packages/sdk/src/types.ts VERBATIM (single source of
 * truth) and computes instruction discriminators from the canonical
 * `sha256("global:<name>")` rule so nothing can drift by hand-editing.
 *
 * Run: node scripts/generate-api-contract.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const typesPath = join(root, "packages/sdk/src/types.ts");
const typesSource = readFileSync(typesPath, "utf8");
const typesSha256 = createHash("sha256").update(typesSource).digest("hex");

const discriminator = (name) =>
  createHash("sha256").update(`global:${name}`).digest("hex").slice(0, 16);

const programId = "HTVmc9oLAhACScGAM9sxeCHJh9xw9SbLDKEyVpQ2eR8E";

const contract = {
  contractVersion: "1.0.1",
  project: "AEGIS-PERP (aegis-protocol)",
  tray: 1,
  purpose:
    "Shared governance contract: exact TypeScript interfaces, base58 PDA seeds, error codes and payload schemas. Tray 2 builds the frontend and Tray 3 gates the release against this file; the Rust program and the SDK mirror it.",
  generatedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  repository: {
    url: "https://github.com/bitfarmnetwork/fariztiger",
    branch: "arena/51f3bc00-fariztiger",
  },
  stack: {
    anchor: "1.2.1",
    solanaCli: "4.1.2 (Agave)",
    rust: "stable >= 1.89 (built with 1.100.1)",
    "@solana/kit": "8.6.0",
    codama: "1.11.0",
    "@codama/renderers-js": "2.9.1",
    pythSolanaReceiverSdk: "2.0.0",
    litesvm: "0.18.3 (rust) / 1.6.3 (npm)",
    vitest: "5.1.2",
    "@pythnetwork/hermes-client": "3.1.0",
    packageManager: "npm",
  },
  program: {
    name: "aegis_guard",
    rustCrate: "aegis-guard",
    programId,
    cluster: "devnet",
    idl: "01_TRAY1_PROTOCOL/idl/aegis_guard.json",
    anchorVersion: "1.2.1",
  },
  constants: {
    BPS_DENOMINATOR: 10000,
    PRICE_SCALE: "1000000000",
    PRICE_SCALE_EXP: 9,
    SECONDS_PER_DAY: 86400,
    MAX_LEVERAGE_CAP: 100,
    MIN_MAX_DAILY_LOSS_BPS: 1,
    MAX_MAX_DAILY_LOSS_BPS: 10000,
    MIN_AUTO_HEDGE_THRESHOLD_BPS: 1,
    MAX_AUTO_HEDGE_THRESHOLD_BPS: 10000,
    DEFAULT_MAX_PRICE_AGE_SECONDS: 60,
    MIN_MAX_PRICE_AGE_SECONDS: 5,
    MAX_MAX_PRICE_AGE_SECONDS: 3600,
    DEFAULT_MAX_CONFIDENCE_BPS: 100,
    MIN_MAX_CONFIDENCE_BPS: 1,
    MAX_MAX_CONFIDENCE_BPS: 100,
    PYTH_SOL_USD_FEED_ID_HEX:
      "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    PYTH_RECEIVER_PROGRAM_ID: "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ",
    PYTH_FEED_ID_SOURCE:
      "https://pyth.network/developers/price-feed-ids#Solana",
  },
  pdaSeeds: {
    guardMandate: {
      role: "Global singleton risk configuration (one PDA, one role)",
      seeds: ['b"mandate"'],
      seedBytesHex: ["6d616e64617465"],
      address: "E6qRgEsgrDWL2AGsS2cgLkRFD98hQc2ZqG5AdKrASNYX",
      canonicalBump: 254,
      authorityIsEmbeddedInSeeds: false,
      notes:
        "Address is fully determined by the program id — clients must derive it, never hardcode a different mandate account. Admin ops add has_one = authority; the kill switch flips revoked=true with no un-revoke path.",
    },
    positionHedge: {
      role: "Per-user guarded position (never a global signer)",
      seeds: [
        'b"position"',
        "owner (base58 address, 32 bytes)",
        "mandate (base58 address, 32 bytes)",
        "positionId (u64 little-endian, 8 bytes) = mandate.position_count at open",
      ],
      seedBytesHex: ["706f736974696f6e"],
      example: {
        owner: "Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL",
        positionId: 0,
        address: "i2fREumXwoN7MdvY7LWgd4kPs1eJVcWH1gp3ASu8oZA",
        canonicalBump: 255,
      },
      notes:
        "positionId is consumed from mandate.position_count at init, so every position address is unique and deterministic; a refused open does not advance the counter.",
    },
    binaryHedge: {
      role: "Standalone binary Yes/No event hedge — user-scoped (v1.0.1)",
      seeds: [
        'b\"binary\"',
        "owner (base58 address, 32 bytes)",
        "binaryId (u64 little-endian, 8 bytes), caller-chosen per owner",
      ],
      seedBytesHex: ["62696e617279"],
      example: {
        owner: "Cxo3Yf63KTEY15cpxvu5t2P94HxtsqJ2FXViz1HAKbGL",
        binaryId: 0,
        address: "GVke4xkjS95zFsxmcprHKLncFw87ZXHmbgao16UnLG6T",
        canonicalBump: 255,
      },
      notes:
        "No mandate in the derivation: the account holds only the staker's rent + stake, so it opens and settles even while the global mandate is paused or revoked.",
    },
  },
  typeScript: {
    sourceFile: "packages/sdk/src/types.ts",
    sha256: typesSha256,
    note: "The interface text below is embedded verbatim from sourceFile at generation time — any edit to types.ts regenerates this contract.",
    interfaces: typesSource,
  },
  payloadSchemas: {
    GuardMandate: {
      account: "GuardMandate",
      pda: "guardMandate",
      fields: [
        { field: "authority", type: "address(base58)", wire: "32 bytes", notes: "admin; revoked permanently by kill switch" },
        { field: "paused", type: "boolean", wire: "u8", notes: "blocks risk-increasing ix only" },
        { field: "revoked", type: "boolean", wire: "u8", notes: "permanent kill-switch flag" },
        { field: "maxDailyLossBps", type: "number", wire: "u16", range: "1..10000" },
        { field: "maxLeverage", type: "number", wire: "u8", range: "1..100" },
        { field: "autoHedgeThresholdBps", type: "number", wire: "u16", range: "1..10000" },
        { field: "pythFeedIdHex", type: "hex(64)", wire: "[u8;32]", notes: "pinned constant, never instruction data" },
        { field: "maxPriceAgeSeconds", type: "bigint", wire: "u64", range: "5..3600", notes: "fail-closed freshness bound" },
        { field: "maxConfidenceBps", type: "number", wire: "u16", range: "1..100", notes: ">100 bps refused by design" },
        { field: "positionCount", type: "bigint", wire: "u64", notes: "monotonic; next position id" },
        { field: "realizedLossBpsToday", type: "bigint", wire: "u64", notes: "sum of stop losses in dayIndex" },
        { field: "dayIndex", type: "bigint", wire: "u64", notes: "unixTimestamp / 86400" },
        { field: "bump", type: "number", wire: "u8", notes: "canonical PDA bump saved at init" },
      ],
    },
    PositionHedge: {
      account: "PositionHedge",
      pda: "positionHedge",
      fields: [
        { field: "owner", type: "address(base58)", wire: "32 bytes" },
        { field: "mandate", type: "address(base58)", wire: "32 bytes", notes: "has_one on every handler" },
        { field: "positionId", type: "bigint", wire: "u64" },
        { field: "side", type: '"long" | "short"', wire: "enum u8", values: ["long", "short"] },
        { field: "status", type: '"open" | "stopped" | "hedged"', wire: "enum u8", values: ["open", "stopped", "hedged"] },
        { field: "size", type: "bigint", wire: "u64", notes: "margin, quote units" },
        { field: "entryPrice", type: "bigint", wire: "u64", notes: "PRICE_SCALE (10^9)" },
        { field: "stopLossPrice", type: "bigint", wire: "u64", notes: "PRICE_SCALE (10^9)" },
        { field: "openedAtTimestamp", type: "bigint", wire: "i64" },
        { field: "stoppedAtPrice", type: "bigint | null", wire: "Option<u64>", notes: "set on protective stop" },
        { field: "hedgeNotional", type: "bigint | null", wire: "Option<u64>", notes: "margin x maxLeverage on hedge" },
        { field: "hedgeOutcome", type: '"yes" | "no" | null', wire: "Option<enum u8>", notes: "long→no, short→yes" },
        { field: "bump", type: "number", wire: "u8" },
      ],
    },
    BinaryHedge: {
      account: "BinaryHedge",
      pda: "binaryHedge",
      fields: [
        { field: "owner", type: "address(base58)", wire: "32 bytes" },
        { field: "binaryId", type: "bigint", wire: "u64", notes: "caller-chosen; last PDA seed" },
        { field: "side", type: '"yes" | "no"', wire: "enum u8", values: ["yes", "no"] },
        { field: "pythFeedIdHex", type: "hex(64)", wire: "[u8;32]", notes: "pinned constant at open, never instruction data" },
        { field: "targetPrice", type: "bigint", wire: "u64", notes: "PRICE_SCALE; yes wins when settle >= target" },
        { field: "expiryTimestamp", type: "bigint", wire: "i64", notes: "settlement allowed at/after this" },
        { field: "collateralLamports", type: "bigint", wire: "u64", notes: "stake; account holds rent + stake" },
        { field: "openedAtTimestamp", type: "bigint", wire: "i64" },
        { field: "status", type: '"open" | "settled_won" | "settled_lost"', wire: "enum u8", values: ["open", "settled_won", "settled_lost"] },
        { field: "settledPrice", type: "bigint | null", wire: "Option<u64>", notes: "recorded at settlement" },
        { field: "settledAtTimestamp", type: "bigint | null", wire: "Option<i64>" },
        { field: "bump", type: "number", wire: "u8" },
      ],
    },
    PythPriceSnapshot: {
      account: null,
      pda: null,
      notes: "Off-chain snapshot from Hermes for display/simulation; the program re-verifies independently on-chain.",
      fields: [
        { field: "feedIdHex", type: "hex(64)", wire: "string" },
        { field: "price", type: "bigint", wire: "i64 raw pyth" },
        { field: "conf", type: "bigint", wire: "u64 raw pyth" },
        { field: "expo", type: "number", wire: "i32" },
        { field: "publishTimeUnix", type: "bigint", wire: "i64" },
        { field: "priceScaled", type: "bigint", wire: "u64", notes: "normalised to 10^9" },
        { field: "confidenceBps", type: "bigint", wire: "u128-derived", notes: "conf * 10000 / price" },
        { field: "ageSeconds", type: "bigint", wire: "u64-derived" },
        { field: "verificationLevel", type: '"full"', wire: "literal", notes: "anything else is refused on-chain" },
      ],
    },
    ShockSimulationResult: {
      account: null,
      pda: null,
      notes: "Pure client-side simulation of the on-chain guard decision (stop > hedge > none); produced by packages/sdk/src/shock.ts.",
      fields: [
        { field: "generatedAtUnix", type: "bigint", wire: "i64" },
        { field: "mandate", type: "Pick<GuardMandate, ...>", wire: "object", notes: "limits snapshot" },
        { field: "position", type: "Pick<PositionHedge, ...>", wire: "object", notes: "position snapshot" },
        { field: "basePriceScaled", type: "bigint", wire: "u64" },
        { field: "shocks", type: "ShockOutcome[]", wire: "array", notes: "default ladder -50%..+50% step 5%" },
        { field: "shocks[].shockBps", type: "number", wire: "i32", notes: "signed price change, bps" },
        { field: "shocks[].priceAfterScaled", type: "bigint", wire: "u64" },
        { field: "shocks[].adverseMoveBps", type: "number", wire: "u64-derived", notes: "direction-aware from entry" },
        { field: "shocks[].breachesStop", type: "boolean", wire: "bool" },
        { field: "shocks[].breachesAutoHedge", type: "boolean", wire: "bool" },
        { field: "shocks[].projectedLossBps", type: "number", wire: "u64-derived", notes: "capped at 10000" },
        { field: "shocks[].recommendedAction", type: '"none" | "protective_stop" | "binary_hedge"', wire: "enum string" },
        { field: "worstCase", type: "{ maxAdverseMoveBps, projectedLossBps, recommendedAction }", wire: "object" },
      ],
    },
    DevnetReceipt: {
      account: null,
      pda: null,
      notes: "File schema for 01_TRAY1_PROTOCOL/devnet-receipts.json (skill section 5). Every proof comes from a real confirmed transaction read back with getTransaction; never hand-edited.",
      fields: [
        { field: "cluster", type: '"devnet"', wire: "literal" },
        { field: "programId", type: "address(base58)", wire: "string" },
        { field: "deploySignature", type: "string | null", wire: "base58" },
        { field: "idlSha256", type: "hex(64)", wire: "string" },
        { field: "anchorVersion", type: "string", wire: "string" },
        { field: "gitCommit", type: "string | null", wire: "sha" },
        { field: "generatedAtUtc", type: "string", wire: "ISO-8601" },
        { field: "status", type: '"complete" | "partial" | "pending"', wire: "enum string" },
        {
          field: "proofs",
          type: "DevnetReceiptProof[]",
          wire: "array",
          notes: "each: name, signature, slot, blockTimeUtc, explorer, expect, observed, status",
        },
      ],
    },
  },
  errorCodes: {
    program: [
      { number: 6000, name: "MathOverflow", message: "Arithmetic overflow; refusing to continue" },
      { number: 6001, name: "StaleOracleRefused", message: "Oracle price is stale, unverified, or older than the mandate allows; failing closed" },
      { number: 6002, name: "WideConfidenceRefused", message: "Oracle confidence interval wider than the mandate limit; failing closed" },
      { number: 6003, name: "InvalidOraclePrice", message: "Oracle reported a non-positive price" },
      { number: 6004, name: "OracleFeedMismatch", message: "Oracle feed id does not match the mandate's pinned feed" },
      { number: 6005, name: "ProtocolHalted", message: "Mandate is paused or revoked; risk-increasing instruction refused" },
      { number: 6006, name: "ZeroAmount", message: "Amount must be greater than zero" },
      { number: 6007, name: "InvalidStopLoss", message: "Stop loss price is on the wrong side of entry for this side" },
      { number: 6008, name: "InvalidParameter", message: "Instruction parameter outside its hard bounds" },
      { number: 6009, name: "DailyLossLimitExceeded", message: "Daily loss budget exhausted for the current day" },
      { number: 6010, name: "PositionNotActive", message: "Position is not open" },
      { number: 6011, name: "CastOverflow", message: "Narrowing cast refused" },
      { number: 6012, name: "AlreadyRevoked", message: "Mandate already revoked by the kill switch" },
      { number: 6013, name: "Unauthorized", message: "Signer is not authorized for this account" },
      { number: 6014, name: "BinaryNotExpired", message: "Binary hedge cannot settle before its expiry timestamp" },
      { number: 6015, name: "BinaryAlreadySettled", message: "Binary hedge is already settled" },
      { number: 6016, name: "BinaryExpired", message: "Binary hedge expiry must be in the future when opened" },
    ],
    anchorConstraint: [
      { number: 2001, name: "ConstraintHasOne" },
      { number: 2002, name: "ConstraintSigner" },
      { number: 2004, name: "ConstraintOwner" },
      { number: 2006, name: "ConstraintSeeds" },
    ],
    system: [
      { number: 0, name: "AccountAlreadyInUse", notes: "re-initialising an existing PDA (system allocate guard)" },
    ],
    matching:
      "Frontends and tests match on the exact NAME and NUMBER; hex form is `custom program error: 0x<hex>`.",
  },
  instructions: [
    {
      name: "initialize_mandate",
      discriminatorHex: discriminator("initialize_mandate"),
      args: [
        { name: "max_daily_loss_bps", type: "u16" },
        { name: "max_leverage", type: "u8" },
        { name: "auto_hedge_threshold_bps", type: "u16" },
      ],
      accounts: [
        { name: "authority", writable: true, signer: true, notes: "pays rent; becomes mandate.authority" },
        { name: "mandate", writable: true, signer: false, notes: "init PDA [mandate]" },
        { name: "systemProgram", writable: false, signer: false },
      ],
      invariants: [
        "PDA init — re-initialisation refused (system allocate guard, custom 0)",
        "pyth_feed_id set from program constant PYTH_SOL_USD_FEED_ID_HEX — never from args",
        "all parameters clamped to hard min/max constants",
      ],
      riskClass: "setup",
    },
    {
      name: "open_guarded_position",
      discriminatorHex: discriminator("open_guarded_position"),
      args: [
        { name: "side", type: "Side" },
        { name: "size", type: "u64" },
        { name: "entry_price", type: "u64" },
        { name: "stop_loss_price", type: "u64" },
      ],
      accounts: [
        { name: "owner", writable: true, signer: true, notes: "pays rent" },
        { name: "mandate", writable: true, signer: false, notes: "PDA [mandate], bump saved" },
        { name: "position", writable: true, signer: false, notes: "init PDA [position, owner, mandate, position_count]" },
        { name: "systemProgram", writable: false, signer: false },
      ],
      invariants: [
        "refused when mandate.paused OR mandate.revoked (ProtocolHalted)",
        "refused when realized_loss_bps_today >= max_daily_loss_bps (DailyLossLimitExceeded)",
        "daily budget resets on dayIndex change",
        "size > 0; stop must be losing-side of entry for the side (InvalidStopLoss)",
        "notional = size x max_leverage checked through u64 — u64::MAX size → MathOverflow",
        "position_count checked_add — overflow → MathOverflow",
      ],
      riskClass: "risk-increasing",
    },
    {
      name: "trigger_ember_guard_or_hedge",
      discriminatorHex: discriminator("trigger_ember_guard_or_hedge"),
      args: [],
      accounts: [
        { name: "crank", writable: false, signer: true, notes: "permissionless protective crank" },
        { name: "mandate", writable: true, signer: false, notes: "books stop loss into realized_loss_bps_today" },
        { name: "positionOwner", writable: false, signer: false, notes: "seed source; must equal position.owner" },
        { name: "position", writable: true, signer: false, notes: "PDA [position, positionOwner, mandate, position_id]" },
        { name: "priceUpdate", writable: false, signer: false, notes: "Pyth PriceUpdateV2, owner = receiver program" },
      ],
      invariants: [
        "single fail-closed oracle read: stale/partial → StaleOracleRefused; feed mismatch → OracleFeedMismatch; price <= 0 → InvalidOraclePrice; conf > max → WideConfidenceRefused",
        "price through stop → protective stop + loss booking; adverse move >= auto_hedge_threshold_bps → binary Yes/No hedge; else observe (success, no state change)",
        "allowed while paused and after kill switch — protective instructions never trap funds",
        "position.status must be Open (PositionNotActive)",
      ],
      riskClass: "risk-reducing",
    },
    {
      name: "kill_switch_revoke",
      discriminatorHex: discriminator("kill_switch_revoke"),
      args: [],
      accounts: [
        { name: "authority", writable: true, signer: true, notes: "has_one = mandate.authority" },
        { name: "mandate", writable: true, signer: false },
      ],
      invariants: [
        "single transaction: paused = true AND revoked = true",
        "second pull refused (AlreadyRevoked); no un-revoke instruction exists",
        "blocks all risk-increasing and all admin instructions afterwards",
      ],
      riskClass: "emergency",
    },
    {
      name: "set_pause",
      discriminatorHex: discriminator("set_pause"),
      args: [{ name: "paused", type: "bool" }],
      accounts: [
        { name: "authority", writable: false, signer: true },
        { name: "mandate", writable: true, signer: false },
      ],
      invariants: ["reversible; refused after revocation (AlreadyRevoked)", "never blocks protective instructions"],
      riskClass: "admin",
    },
    {
      name: "emergency_close_position",
      discriminatorHex: discriminator("emergency_close_position"),
      args: [{ name: "position_id", type: "u64" }],
      accounts: [
        { name: "owner", writable: true, signer: true, notes: "receives the reclaimed lamports" },
        { name: "mandate", writable: false, signer: false, notes: "seed source only — paused/revoked NOT checked" },
        { name: "position", writable: true, signer: false, notes: "PDA [position, owner, mandate, position_id]; close = owner" },
      ],
      invariants: [
        "NO PriceUpdateV2 account in the layout — no oracle dependency by construction",
        "allowed while paused and after the kill switch — an owner's exit is never gated",
        "has_one owner (Unauthorized 6013) + seeds (ConstraintSeeds 2006) bind the caller to the position",
        "close = owner reclaims every lamport (rent) on the account in the same transaction",
      ],
      riskClass: "risk-reducing",
    },
    {
      name: "open_binary_hedge",
      discriminatorHex: discriminator("open_binary_hedge"),
      args: [
        { name: "binary_id", type: "u64" },
        { name: "side", type: "HedgeOutcome" },
        { name: "target_price", type: "u64" },
        { name: "expiry_timestamp", type: "i64" },
        { name: "collateral_lamports", type: "u64" },
      ],
      accounts: [
        { name: "owner", writable: true, signer: true, notes: "pays stake + rent" },
        { name: "binary", writable: true, signer: false, notes: "init PDA [binary, owner, binary_id]; holds rent + stake" },
        { name: "systemProgram", writable: false, signer: false },
      ],
      invariants: [
        "user-scoped: no mandate account — openable while paused/revoked (users never trapped)",
        "pyth_feed_id copied from program constant PYTH_SOL_USD_FEED_ID_HEX — never from args",
        "expiry must be in (now + 30 s, now + 30 d] (BinaryExpired / InvalidParameter)",
        "collateral_lamports > 0 (ZeroAmount); stake transferred owner -> binary PDA",
      ],
      riskClass: "risk-increasing",
    },
    {
      name: "settle_binary_hedge",
      discriminatorHex: discriminator("settle_binary_hedge"),
      args: [{ name: "binary_id", type: "u64" }],
      accounts: [
        { name: "owner", writable: true, signer: true, notes: "settles own hedge; receives refund on a win" },
        { name: "binary", writable: true, signer: false, notes: "PDA [binary, owner, binary_id]; stays Open when the oracle read refuses" },
        { name: "mandate", writable: true, signer: false, notes: "forfeit escrow for a losing stake" },
        { name: "priceUpdate", writable: false, signer: false, notes: "Pyth PriceUpdateV2" },
      ],
      invariants: [
        "fail-closed: stale > 3600 s or non-Full -> StaleOracleRefused; conf > 100 bps -> WideConfidenceRefused; wrong feed -> OracleFeedMismatch; price <= 0 -> InvalidOraclePrice — stake stays locked for retry",
        "settle only at/after expiry (BinaryNotExpired 6014); once only (BinaryAlreadySettled 6015)",
        "Yes wins when the settle price >= target; No wins when it is below — deterministic",
        "won -> stake refunded to owner; lost -> stake credited to the mandate escrow",
      ],
      riskClass: "risk-reducing",
    },
    {
      name: "update_oracle_bounds",
      discriminatorHex: discriminator("update_oracle_bounds"),
      args: [
        { name: "max_price_age_seconds", type: "u64" },
        { name: "max_confidence_bps", type: "u16" },
      ],
      accounts: [
        { name: "authority", writable: false, signer: true },
        { name: "mandate", writable: true, signer: false },
      ],
      invariants: [
        "clamped to [5, 3600] seconds and [1, 100] bps — an admin cannot disable the checks",
        "refused after revocation (AlreadyRevoked)",
      ],
      riskClass: "admin",
    },
  ],
  oraclePolicy: {
    sdkCallSite: "programs/aegis-guard/src/oracle.rs::read_price_fail_closed (ONLY call site)",
    verification: "get_price_no_older_than enforces Full Wormhole verification — get_price_unchecked is never used",
    freshness: "publish_time + max_price_age_seconds >= clock.unix_timestamp else StaleOracleRefused",
    feedPinning: "feed id compared against mandate.pyth_feed_id (constant at init) else OracleFeedMismatch",
    confidence: "conf * 10000 / price <= max_confidence_bps else WideConfidenceRefused (mission: >100 bps refused)",
    nonPositive: "price <= 0 → InvalidOraclePrice",
    fallback: "NONE — no last-good cache, no admin override, no TWAP substitution; the instruction refuses",
    accountOwner: "PriceUpdateV2 account must be owned by the Pyth receiver program (Anchor owner constraint)",
  },
  truthBoundary: {
    "risk-increasing (open_guarded_position)": "blocked while paused AND while revoked",
    "risk-reducing (trigger_ember_guard_or_hedge)": "ALWAYS allowed — including paused and after kill switch, so protective stops cannot be trapped",
    "admin (set_pause, update_oracle_bounds)": "allowed while paused; refused after revocation",
    "custody": "NON-CUSTODIAL — the program holds no user funds; accounts are risk records only, so there is no token transfer path, no vault, and the Token-2022 extension rules are not applicable (documented N/A)",
    "post-CPI reload": "N/A — the program performs no CPIs that mutate accounts it later reads (its only CPIs are system-program creates at init, which happen before any read)",
    "slippage": "N/A — no swap path; stop-side sanity is enforced by InvalidStopLoss",
    oracleFailureEffect: "only the protective trigger refuses; users' funds live in their own wallets at all times",
  },
  devnetReceipts: {
    path: "01_TRAY1_PROTOCOL/devnet-receipts.json",
    schema: "DevnetReceipt",
    rule: "Every proof entry comes from a real confirmed transaction read back with getTransaction; refused-by-design proofs record their actual error code; anything not done is status=pending — never fabricated.",
  },
};

const outDir = join(root, "00_GOVERNANCE");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "api-contract.json");
writeFileSync(outPath, `${JSON.stringify(contract, null, 2)}\n`, "utf8");
console.log(`wrote ${outPath}`);
console.log(`types.ts sha256: ${typesSha256}`);
for (const instruction of contract.instructions) {
  console.log(`discriminator ${instruction.name}: ${instruction.discriminatorHex}`);
}

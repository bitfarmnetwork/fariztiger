"use client";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useClient } from "@solana/react";
import { isAddress, createSolanaRpc } from "@solana/kit";
import { browserRpcUrl } from "../lib/browser-rpc";
import {
  useWallets,
  useWalletStatus,
  useConnectedWallet,
  useConnect,
  useDisconnect,
  WalletReadyGate,
} from "@solana/kit-plugin-wallet/react";
import {
  getPositionHedgeDecoder,
  POSITION_HEDGE_DISCRIMINATOR,
} from "../../../../packages/sdk/lib/generated/accounts/positionHedge";
import { AEGIS_GUARD_PROGRAM_ADDRESS } from "../../../../packages/sdk/lib/config/addresses";
import type { GuardMandate, Side } from "../../../../packages/sdk/lib/types";
import { scaleToPriceScale } from "../../../../packages/sdk/lib/math";
import type { AppClient } from "../../app/providers";
import {
  decimal,
  money,
  ticketRisk,
  eventRisk,
  QUOTE_SCALE,
  PRICE_SCALE,
} from "../risk";
import {
  oracleStatus,
  walletVersionError,
  type Feed,
  type OraclePolicy,
} from "../lib/oracle";
import { receiptCandidates } from "../lib/receipts";
import { readableError, ensureError } from "../lib/errors";
import {
  buildOpen,
  buildGlobalHalt,
  sendVerified,
  estimateNativeCosts,
} from "../lib/transactions";
import { SCENARIO_DEFAULTS } from "../lib/scenario-defaults";
import { TokenIcon } from "./TokenIcon";
import type { TokenSymbol } from "../lib/token-vectors";
import { ProtocolActions } from "./ProtocolActions";
import { ProtectionChart } from "./ProtectionChart";
import { OracleBanner } from "./OracleBanner";
import { ShockSimulatorPanel } from "./ShockSimulatorPanel";
interface PriceResponse {
  executionEligible?: boolean;
  source?: string;
  feeds: Array<Feed>;
  policy: OraclePolicy | null;
  status: string;
  error?: string;
  setupError?: string;
  receivedAt?: number;
}
interface Proof {
  name: string;
  signature: string;
  verified: boolean;
  observed: string;
  expect: string;
  slot: number | null;
  sourceObserved?: string;
  verificationStatus?: string;
  blockTimeUtc?: string | null;
}
interface Receipts {
  status: string;
  reason?: string;
  proofs: Array<Proof>;
  verifiedCount?: number;
  proofCount?: number;
  sourceGeneratedAtUtc?: string;
}
interface Position {
  address: string;
  positionId: bigint;
  side: number;
  status: number;
  size: bigint;
  entryPrice: bigint;
  stopLossPrice: bigint;
}
const POLL_MS = 5000;
function percent(bps: bigint) {
  return `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;
}
function hydrateMandate(value: Record<string, unknown>): GuardMandate {
  return {
    ...value,
    maxPriceAgeSeconds: BigInt(String(value.maxPriceAgeSeconds)),
    positionCount: BigInt(String(value.positionCount)),
    realizedLossBpsToday: BigInt(String(value.realizedLossBpsToday)),
    dayIndex: BigInt(String(value.dayIndex)),
  } as unknown as GuardMandate;
}
function priceLabel(feed: Feed, field: "price" | "conf" = "price") {
  try {
    const raw = BigInt(feed[field]);
    if (field === "conf" && raw === 0n) return money(0n, PRICE_SCALE, 6);
    return money(
      scaleToPriceScale(raw, feed.expo),
      PRICE_SCALE,
      field === "conf" ? 6 : 2,
    );
  } catch {
    return "Unavailable";
  }
}

export function Terminal() {
  const client = useClient<AppClient>();
  const [walletHydrated, setWalletHydrated] = useState(false);
  useEffect(() => setWalletHydrated(true), []);
  const wallets = useWallets(client);
  const walletStatus = useWalletStatus(client);
  const connected = useConnectedWallet(client);
  const connect = useConnect(client);
  const disconnect = useDisconnect(client);
  const [walletOpen, setWalletOpen] = useState(false);
  const [prices, setPrices] = useState<PriceResponse>({
    feeds: [],
    policy: null,
    status: "STALE_ORACLE_REFUSED",
  });
  const [mandate, setMandate] = useState<GuardMandate | null>(null);
  const [setup, setSetup] = useState<string | null>(
    "Loading on-chain mandate…",
  );
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [theme, setTheme] = useState<"twilight" | "studio">("twilight");
  const [shock, setShock] = useState(SCENARIO_DEFAULTS.shockBps);
  const [market, setMarket] = useState("SOL/USD");
  const [side, setSide] = useState<Side>("long");
  const [mode, setMode] = useState<"perp" | "event">("perp");
  const [outcome, setOutcome] = useState<"yes" | "no">("no");
  const [scenarioEntry, setScenarioEntry] = useState(SCENARIO_DEFAULTS.entryWhenNoReference);
  const [size, setSize] = useState(SCENARIO_DEFAULTS.collateral);
  const [leverage, setLeverage] = useState(SCENARIO_DEFAULTS.leverage);
  const [stopBps, setStopBps] = useState(SCENARIO_DEFAULTS.stopBps);
  const [slippage, setSlippage] = useState(SCENARIO_DEFAULTS.slippageBps);
  const [feeBps, setFeeBps] = useState(SCENARIO_DEFAULTS.feeBps);
  const [premium, setPremium] = useState("");
  const [contracts, setContracts] = useState("");
  const [nativeCosts, setNativeCosts] = useState<{
    fee: bigint;
    rent: bigint;
    estimatedAt: number;
  } | null>(null);
  const [costError, setCostError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transactionStage, setTransactionStage] = useState("");
  const [transactionSignature, setTransactionSignature] = useState<
    string | null
  >(null);
  const [transactionError, setTransactionError] = useState<string | null>(null);
  const [replay, setReplay] = useState(false);
  const [receipts, setReceipts] = useState<Receipts | null>(null);
  const [tab, setTab] = useState<"positions" | "audit">("positions");
  const [positions, setPositions] = useState<Array<Position>>([]);
  const [positionState, setPositionState] = useState(
    "Connect a wallet to read your on-chain risk records.",
  );
  const [histories, setHistories] = useState<Record<string,Array<{time:number;price:bigint}>>>({});
  const history=histories[market]??[];
  const streamActive = useRef(false);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [pythResponse, stateResponse] = await Promise.all([
        streamActive.current
          ? Promise.resolve(null)
          : fetch("/api/pyth", { cache: "no-store", signal }),
        fetch("/api/state", { cache: "no-store", signal }),
      ]);
      if (pythResponse && !streamActive.current) {
        const pyth = (await pythResponse.json()) as PriceResponse;
        setPrices(pyth);
      }
      const state = (await stateResponse.json()) as {
        mandate: Record<string, unknown> | null;
        error?: string;
      };
      setMandate(state.mandate ? hydrateMandate(state.mandate) : null);
      setSetup(state.error ?? null);
    } catch (error: unknown) {
      if (!signal?.aborted) {
        setPrices((previous) => ({
          ...previous,
          status: "STALE_ORACLE_REFUSED",
          error: ensureError(error).message,
        }));
        setMandate(null);
        setSetup("RPC or oracle connection unavailable");
      }
    }
  }, []);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let disposed = false;
    let stream: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;
    function refuse(reason: string) {
      streamActive.current = false;
      setPrices((previous) => ({
        ...previous,
        status: "STALE_ORACLE_REFUSED",
        error: reason,
      }));
      stream?.close();
      clearTimeout(retry);
      if (!disposed) retry = setTimeout(open, 5000);
    }
    function open() {
      if (disposed) return;
      stream = new EventSource("/api/pyth/stream");
      stream.onmessage = (event) => {
        try {
          const update = JSON.parse(event.data) as PriceResponse;
          if (!Array.isArray(update.feeds) || typeof update.status !== "string")
            throw new Error("Malformed oracle stream");
          setPrices(update);
          streamActive.current = update.status === "FRESH";
          if (update.error) refuse(update.error);
        } catch (error: unknown) {
          refuse(ensureError(error).message);
        }
      };
      stream.onerror = () =>
        refuse("On-chain observation stream disconnected; trading refused");
    }
    open();
    return () => {
      disposed = true;
      streamActive.current = false;
      clearTimeout(retry);
      stream?.close();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let stopped = false;
    async function cycle() {
      await refresh(controller.signal);
      if (!stopped) timer = setTimeout(cycle, POLL_MS);
    }
    let timer: ReturnType<typeof setTimeout>;
    void cycle();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setAck(false);
  }, [
    size,
    leverage,
    side,
    stopBps,
    slippage,
    feeBps,
    mode,
    outcome,
    premium,
    contracts,
    market,
    scenarioEntry,
    connected?.account.address,
  ]);
  const selectedFeed = prices.feeds.find((feed) => feed.symbol === market);
  const solFeed = prices.feeds.find((feed) => feed.symbol === "SOL/USD");
  const status = oracleStatus(
    solFeed,
    prices.policy,
    now,
    prices.status === "FRESH",
  );
  function referenceFresh(feed: Feed | undefined): boolean {
    if (!feed || !prices.policy) return false;
    // BTC/ETH are public references, not alternate program feeds. Only SOL's
    // unchanged PDA-pinned feed is accepted by the submission gate above.
    const referencePolicy =
      feed.symbol === "SOL/USD"
        ? prices.policy
        : { ...prices.policy, feedId: feed.id };
    return (
      oracleStatus(feed, referencePolicy, now, prices.status === "FRESH") ===
      "FRESH"
    );
  }
  const feedIsFresh = referenceFresh(selectedFeed);
  useEffect(() => {
    if (!selectedFeed) return;
    try {
      const value = scaleToPriceScale(
        BigInt(selectedFeed.price),
        selectedFeed.expo,
      );
      setHistories(previous=>{
        const ticks=previous[market]??[];
        if(ticks.at(-1)?.time===selectedFeed.publishTime)return previous;
        return {...previous,[market]:[...ticks,{time:selectedFeed.publishTime,price:value}].slice(-120)};
      });
    } catch {
      /* Invalid observed values are not charted. */
    }
  }, [selectedFeed,market]);
  const entry = useMemo(() => {
    try {
      return selectedFeed
        ? scaleToPriceScale(BigInt(selectedFeed.price), selectedFeed.expo)
        : scenarioEntry
          ? decimal(scenarioEntry, PRICE_SCALE)
          : null;
    } catch {
      return null;
    }
  }, [selectedFeed, scenarioEntry]);
  let collateral = 0n;
  let risk: ReturnType<typeof ticketRisk> | null = null;
  let binary: ReturnType<typeof eventRisk> | null = null;
  let inputError: string | null = null;
  try {
    if (size) collateral = decimal(size);
    if (collateral > 0n && entry)
      risk = ticketRisk(
        collateral,
        leverage,
        entry,
        side,
        stopBps,
        feeBps,
        slippage,
      );
    if (premium && contracts)
      binary = eventRisk(decimal(contracts, 1n), decimal(premium), feeBps);
  } catch (error: unknown) {
    inputError = ensureError(error).message;
  }
  const versionError = connected
    ? walletVersionError(connected.supportedTransactionVersions)
    : null;
  const rpcConfigured =
    Boolean(process.env.NEXT_PUBLIC_SOLANA_RPC_URL) &&
    process.env.NEXT_PUBLIC_CLUSTER === "devnet" &&
    process.env.NEXT_PUBLIC_PROGRAM_ID === AEGIS_GUARD_PROGRAM_ADDRESS;
  const liveMandate =
    mandate &&
    prices.policy &&
    now - prices.policy.fetchedAt <= prices.policy.maxAge;
  const canRecord = Boolean(
    prices.executionEligible === true &&
    !replay &&
    rpcConfigured &&
    mode === "perp" &&
    market === "SOL/USD" &&
    risk &&
    nativeCosts &&
    Date.now() - nativeCosts.estimatedAt < 60000 &&
    liveMandate &&
    status === "FRESH" &&
    connected?.signer &&
    !versionError &&
    ack &&
    !busy &&
    !mandate?.paused &&
    !mandate?.revoked &&
    mandate &&
    leverage === mandate.maxLeverage,
  );
  const canHalt = Boolean(
    !replay &&
    rpcConfigured &&
    liveMandate &&
    connected?.signer &&
    !versionError &&
    !mandate?.revoked &&
    mandate?.authority === connected?.account.address &&
    !busy,
  );
  useEffect(() => {
    let cancelled = false;
    setNativeCosts(null);
    setCostError(null);
    if (
      !connected?.signer ||
      !mandate ||
      !risk ||
      !rpcConfigured ||
      mode !== "perp" ||
      market !== "SOL/USD"
    )
      return;
    const signer = connected.signer;
    const disclosure = risk;
    const positionId = mandate.positionCount;
    async function estimate() {
      try {
        const instruction = await buildOpen(signer, {
          side,
          positionId,
          size: collateral,
          entryPrice: entry!,
          stopLossPrice: disclosure.guard,
        });
        const costs = await estimateNativeCosts(
          client,
          instruction,
          signer,
          true,
        );
        if (!cancelled) setNativeCosts(costs);
      } catch (error: unknown) {
        if (!cancelled) setCostError(readableError(error));
      }
    }
    const timer = setTimeout(() => void estimate(), 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    connected,
    mandate?.positionCount,
    collateral,
    entry,
    side,
    stopBps,
    rpcConfigured,
    mode,
    market,
    client,
  ]);
  const loadPositions = useCallback(async () => {
    if (!connected) {
      setPositions([]);
      setPositionState("Connect a wallet to read your on-chain risk records.");
      return;
    }
    if (!rpcConfigured) {
      setPositionState(
        "Setup required: configure the Devnet RPC, cluster and program ID.",
      );
      return;
    }
    if (!isAddress(connected.account.address)) {
      setPositionState("Invalid wallet address");
      return;
    }
    setPositionState("Loading owner-filtered program accounts…");
    try {
      const rpc = createSolanaRpc(browserRpcUrl());
      const accounts = await rpc
        .getProgramAccounts(AEGIS_GUARD_PROGRAM_ADDRESS, {
          encoding: "base64",
          commitment: "confirmed",
          filters: [
            {
              memcmp: {
                offset: 8n,
                bytes: connected.account.address,
                encoding: "base58",
              },
            },
          ],
        })
        .send({ abortSignal: AbortSignal.timeout(8000) });
      const decoded = accounts.flatMap((account) => {
        const bytes = Uint8Array.from(atob(account.account.data[0]), (char) =>
          char.charCodeAt(0),
        );
        if (
          !POSITION_HEDGE_DISCRIMINATOR.every(
            (value, index) => bytes[index] === value,
          )
        )
          return [];
        const record = getPositionHedgeDecoder().decode(bytes);
        return [{ ...record, address: account.pubkey }];
      });
      setPositions(decoded);
      setPositionState(
        decoded.length
          ? "Read directly from Devnet · risk records, not funded positions"
          : "No on-chain risk records found for this wallet.",
      );
    } catch (error: unknown) {
      setPositions([]);
      setPositionState(readableError(error));
    }
  }, [connected, rpcConfigured]);
  useEffect(() => {
    void loadPositions();
  }, [loadPositions]);
  useEffect(()=>{
    if(tab!=="audit")return;
    const previous=document.activeElement;
    const close=document.querySelector<HTMLButtonElement>('[aria-label="Close receipt drawer"]');
    close?.focus();
    function key(event:KeyboardEvent){if(event.key==="Escape"){setTab("positions");setReplay(false);}}
    window.addEventListener("keydown",key);
    return ()=>{window.removeEventListener("keydown",key);if(previous instanceof HTMLElement)previous.focus();};
  },[tab]);
  async function loadReplay() {
    setReplay(true);
    setTab("audit");
    setReceipts(null);
    try {
      // Display the real supplied history immediately while the paced RPC check runs.
      const historyResponse = await fetch("/devnet-receipts.json", {
        cache: "no-store",
      });
      if (historyResponse.ok) {
        const history = receiptCandidates(
          await historyResponse.json(),
          AEGIS_GUARD_PROGRAM_ADDRESS,
        );
        setReceipts({
          status: "RECEIPTS_LOADED_RECHECK_IN_PROGRESS",
          proofCount: history.proofs.length,
          verifiedCount: 0,
          sourceGeneratedAtUtc: history.generatedAtUtc,
          proofs: history.proofs.map((proof) => ({
            ...proof,
            verified: false,
            observed: "RPC check pending",
          })),
        });
      }
      const response = await fetch("/api/receipts", { cache: "no-store" });
      setReceipts((await response.json()) as Receipts);
    } catch (error: unknown) {
      setReceipts((previous) => ({
        ...previous,
        status: previous?.proofs.length
          ? "RECEIPTS_LOADED_RECHECK_PENDING"
          : "PENDING_DEVNET_RECEIPT",
        proofs: previous?.proofs ?? [],
        reason: ensureError(error).message,
      }));
    }
  }
  async function submit(kind: "open" | "halt") {
    if (
      (kind === "open" && !canRecord) ||
      (kind === "halt" && !canHalt) ||
      !connected?.signer ||
      !mandate ||
      replay
    )
      return;
    setBusy(true);
    setTransactionError(null);
    setTransactionSignature(null);
    try {
      const signer = connected.signer;
      const stateResponse = await fetch("/api/state", { cache: "no-store" });
      const state = (await stateResponse.json()) as {
        mandate: Record<string, unknown> | null;
        error?: string;
      };
      if (!state.mandate) throw new Error(state.error ?? "Mandate unavailable");
      const latest = hydrateMandate(state.mandate);
      let instruction;
      if (kind === "halt") {
        if (latest.authority !== signer.address || latest.revoked)
          throw new Error("Unauthorized or AlreadyRevoked");
        instruction = await buildGlobalHalt(signer);
      } else {
        const priceResponse = await fetch("/api/pyth", { cache: "no-store" });
        const snapshot = (await priceResponse.json()) as PriceResponse;
        const feed = snapshot.feeds.find((item) => item.symbol === "SOL/USD");
        if (
          oracleStatus(
            feed,
            snapshot.policy,
            Math.floor(Date.now() / 1000),
            snapshot.status === "FRESH",
          ) !== "FRESH" ||
          !feed
        )
          throw new Error("StaleOracleRefused");
        if (latest.paused || latest.revoked) throw new Error("ProtocolHalted");
        if (latest.maxLeverage !== leverage)
          throw new Error("Mandate leverage changed. Review disclosure again.");
        const current = scaleToPriceScale(BigInt(feed.price), feed.expo);
        // Oracle movement requires a fresh review, rather than silently changing the disclosed record.
        if (current !== entry) {
          setPrices(snapshot);
          setAck(false);
          throw new Error(
            "Oracle price moved. Review the updated ticket and acknowledge again.",
          );
        }
        const record = ticketRisk(
          collateral,
          leverage,
          current,
          side,
          stopBps,
          feeBps,
          slippage,
        );
        instruction = await buildOpen(signer, {
          side,
          positionId: latest.positionCount,
          size: collateral,
          entryPrice: current,
          stopLossPrice: record.guard,
        });
      }
      await sendVerified(client, instruction, signer, (stage, signature) => {
        setTransactionStage(stage);
        if (signature) setTransactionSignature(signature);
      });
      await refresh();
      await loadPositions();
    } catch (error: unknown) {
      setTransactionError(readableError(error));
    } finally {
      setBusy(false);
      setAck(false);
    }
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.altKey && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        document.getElementById("global-halt")?.click();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const maxLoss = mode === "perp" ? risk?.maxLoss : binary?.maxLoss;
  return (
    <div className="terminal-shell" data-theme={theme}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="AEGIS-PERP home">
          <span className="brand-mark">Λ</span>
          <span>
            AEGIS<span className="brand-perp"> / PERP</span>
            <small>RISK BEFORE REWARD</small>
          </span>
        </a>
        <nav aria-label="Main navigation">
          <a className="nav-active" href="#terminal">
            Terminal
          </a>
          <a href="#stress">Stress lab</a>
          <a href="#records" onClick={() => void loadReplay()}>
            Audit trail ↗
          </a>
        </nav>
        <div className="top-actions">
          <button
            className="theme-toggle"
            aria-label="Toggle clay theme"
            onClick={() =>
              setTheme(theme === "twilight" ? "studio" : "twilight")
            }
          >
            {theme === "twilight" ? "☼ Studio" : "☾ Twilight"}
          </button>
          <span className="badge devnet">
            <span className="dot" /> DEVNET
          </span>
          <button
            className="danger-outline"
            id="global-halt"
            title="Permanent authority revocation. Alt + Shift + H. No user funds are moved."
            disabled={!canHalt}
            onClick={() => void submit("halt")}
          >
            ◼ Global Halt
          </button>
          {walletHydrated ? (
            <WalletReadyGate
              client={client}
              fallback={<button disabled>Discovering wallets…</button>}
            >
              <button
                className="connect"
                data-wallet-connected={Boolean(connected)}
                disabled={busy}
                onClick={() => setWalletOpen(!walletOpen)}
              >
                {connected
                  ? `${connected.account.address.slice(0, 4)}…${connected.account.address.slice(-4)}`
                  : "Connect wallet"}{" "}
                <span>↗</span>
              </button>
            </WalletReadyGate>
          ) : (
            <button disabled>Discovering wallets…</button>
          )}
        </div>
      </header>
      {walletOpen && (
        <section className="wallet-panel" aria-label="Wallet selection">
          <h2>Connect to Devnet</h2>
          <p>Wallet Standard · no seed phrases · no automatic signing</p>
          {connected ? (
            <>
              <button
                onClick={() =>
                  void navigator.clipboard.writeText(connected.account.address)
                }
              >
                Copy full address
              </button>
              <button disabled={busy} onClick={() => disconnect.dispatch()}>
                Disconnect
              </button>
            </>
          ) : wallets.length ? (
            wallets.map((wallet) => (
              <button
                disabled={connect.isRunning}
                key={wallet.name}
                onClick={async () => {
                  try {
                    await connect.dispatchAsync(wallet);
                    setWalletOpen(false);
                  } catch (error: unknown) {
                    setTransactionError(readableError(error));
                  }
                }}
              >
                {wallet.name}
              </button>
            ))
          ) : (
            <p>
              No compatible Wallet Standard wallet detected. Install a Solana
              wallet supporting Devnet, then reload.
            </p>
          )}
          <button onClick={() => setWalletOpen(false)}>
            Close wallet panel
          </button>
          <p role="status">{walletStatus}</p>
          {Boolean(connect.error) && (
            <p role="alert">{readableError(connect.error)}</p>
          )}
        </section>
      )}
      <OracleBanner
        feed={solFeed}
        policy={prices.policy}
        connected={prices.status === "FRESH"}
        detail={prices.error ?? prices.setupError ?? setup}
      />
      <main id="terminal">
        <div className="console-title">
          <div>
            <span className="eyebrow">YOUR EDGE. YOUR BOUNDARIES.</span>
            <h1>
              Protection console<span> / 01</span>
            </h1>
          </div>
          <button
            className="replay"
            disabled={busy}
            onClick={() => void loadReplay()}
          >
            ◈{" "}
            {receipts?.verifiedCount === 26
              ? "26 Verified Devnet Receipts"
              : "26 Devnet receipts · verify"}
            <span>Verified Devnet Replay · READ ONLY ↗</span>
          </button>
        </div>
        {replay && (
          <div className="replay-banner">
            <b>READ-ONLY REPLAY</b> Real receipt verification only. Wallet
            execution is disabled.
            <button onClick={() => setReplay(false)}>Exit replay ↗</button>
          </div>
        )}
        <div className="market-strip">
          {["SOL/USD", "BTC/USD", "ETH/USD"].map((symbol) => {
            const feed = prices.feeds.find((item) => item.symbol === symbol);
            const observationalFresh = referenceFresh(feed);
            return (
              <button
                key={symbol}
                className={symbol === market ? "market selected" : "market"}
                onClick={() => setMarket(symbol)}
              >
                <TokenIcon token={symbol.split("/")[0] as TokenSymbol} size={36}/>
                <span>
                  <b>{symbol}</b>
                  <small>
                    Pyth ·{" "}
                    {feed
                      ? `${Math.max(0, now - feed.publishTime)}s ago`
                      : "awaiting feed"}
                  </small>
                </span>
                <span
                  className={
                    observationalFresh
                      ? "market-price"
                      : feed
                        ? "market-price stale"
                        : "market-price"
                  }
                >
                  {feed ? priceLabel(feed) : "—"}
                  <small>
                    {feed
                      ? `± ${priceLabel(feed, "conf")}`
                      : "No price substituted"}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
        <div className="workspace">
          <div className="left-column">
            <section className="panel chart-panel">
              <div className="chart-heading">
                <div>
                  <span className="eyebrow">
                    PRICE & PROTECTION / PYTH ON-CHAIN
                  </span>
                  <h2>
                    <span className="chart-market-name"><TokenIcon token={market.split("/")[0] as TokenSymbol} size={30}/>{market.replace("/", " / ")}</span>{" "}
                    <span className="badge">SPOT REFERENCE</span>
                  </h2>
                </div>
                <span className="badge">
                  {feedIsFresh ? "RECEIVING" : "UNAVAILABLE / STALE"}
                </span>
              </div>
              <div className="chart-value">
                <strong className={feedIsFresh ? "" : "stale"}>
                  {selectedFeed ? priceLabel(selectedFeed) : "—"}
                </strong>
                <span>
                  {selectedFeed
                    ? `± ${priceLabel(selectedFeed, "conf")} confidence`
                    : "Waiting for real market data"}
                </span>
              </div>
              <div
                className="chart"
                aria-label="Live session price observations"
              >
                <ProtectionChart
                  points={history}
                  entry={entry}
                  guard={risk?.guard ?? null}
                  liquidation={risk?.liquidation ?? null}
                  hedge={
                    entry && mandate
                      ? (entry *
                          (10000n +
                            (side === "long" ? -1n : 1n) *
                              BigInt(mandate.autoHedgeThresholdBps))) /
                        10000n
                      : null
                  }
                  shock={shock}
                  side={side}
                />
              </div>
              <div className="chart-footer">
                <span>◉ Pyth · Mainnet RPC · reference only</span>
                <a href="https://pyth.network" target="_blank" rel="noreferrer">
                  Pyth Network ↗ · session OHLC only
                </a>
              </div>
            </section>
            <div id="stress">
              <ShockSimulatorPanel
                shockBps={shock}
                onShockChange={setShock}
                entry={entry}
                collateral={collateral}
                leverage={leverage}
                side={side}
                stopBps={stopBps}
                mandate={mandate}
                anchorSource={selectedFeed ? (feedIsFresh ? "Pyth reference anchor · hypothetical outcomes" : "Stale reference anchor · not executable") : "Default $100 scenario anchor · not a market price"}
              />
            </div>
          </div>
          <aside className={`panel ticket ${mode === "perp" ? "ticket-perp" : "ticket-event"}`} aria-labelledby="ticket-heading">
            <div className="ticket-top">
              <h2 id="ticket-heading"><TokenIcon token={market.split("/")[0] as TokenSymbol} size={24}/>{market} ticket</h2>
              <span className="badge">DEVNET</span>
            </div>
            <div className="ticket-token-pair"><TokenIcon token={market.split("/")[0] as TokenSymbol} size={25}/><strong>{market}</strong><span className="quote-token"><TokenIcon token="USDC" size={22}/> USDC quote model</span></div>
            <div className="segmented">
              <button
                disabled={busy}
                aria-pressed={mode === "perp"}
                onClick={() => setMode("perp")}
              >
                Perpetual
              </button>
              <button
                disabled={busy}
                aria-pressed={mode === "event"}
                onClick={() => setMode("event")}
              >
                Event hedge
              </button>
            </div>
            <p className="ticket-notice ticket-boundary">{mode === "perp" ? "Scenario only · no USDC deposit or perp execution." : "Premium scenario only · funded SOL escrow below."}</p>
            <fieldset disabled={busy}>
              <legend className="sr-only">Trade assumptions</legend>
              {mode === "perp" ? (
                <>
                  <div className="direction">
                    <button
                      aria-pressed={side === "long"}
                      className={side === "long" ? "long selected" : "long"}
                      onClick={() => setSide("long")}
                    >
                      ↗ Long Perp
                    </button>
                    <button
                      aria-pressed={side === "short"}
                      className={side === "short" ? "short selected" : "short"}
                      onClick={() => setSide("short")}
                    >
                      ↘ Short Perp
                    </button>
                  </div>
                  <div className="ticket-input-grid">
                  <label className="field">
                    <span className="field-caption">Collateral <small><TokenIcon token="USDC" size={16}/> USDC</small></span>
                    <input
                      inputMode="decimal"
                      value={size}
                      placeholder="Enter amount"
                      onChange={(event) => setSize(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-caption">Model leverage <small>×</small></span>
                    <input
                      aria-label="Model leverage"
                      type="number"
                      min="1"
                      max={100}
                      value={leverage}
                      onChange={(event) =>
                        setLeverage(Number(event.target.value))
                      }
                    />
                  </label>
                  <label className="field">
                    <span className="field-caption">Stop-Loss Distance <small>(bps)</small></span>
                    <input
                      type="number"
                      min="1"
                      max="9999"
                      value={stopBps}
                      onChange={(event) =>
                        setStopBps(Number(event.target.value))
                      }
                    />
                  </label>
                  <label className="field">
                    <span className="field-caption">Slippage <small>(bps)</small></span>
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      value={slippage}
                      onChange={(event) =>
                        setSlippage(Number(event.target.value))
                      }
                    />
                  </label>
                  </div>
                </>
              ) : (
                <>
                  <div className="direction">
                    <button
                      className="buy-yes"
                      aria-pressed={outcome === "yes"}
                      onClick={() => setOutcome("yes")}
                    >
                      Buy Yes
                    </button>
                    <button
                      className="buy-no"
                      aria-pressed={outcome === "no"}
                      onClick={() => setOutcome("no")}
                    >
                      Buy No
                    </button>
                  </div>
                  <label className="field">
                    Hypothetical premium / contract <span>USD</span>
                    <input
                      inputMode="decimal"
                      value={premium}
                      placeholder="Enter premium, between 0 and 1"
                      onChange={(event) => setPremium(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    Number of contracts
                    <input
                      inputMode="numeric"
                      value={contracts}
                      placeholder="Enter whole contracts"
                      onChange={(event) => setContracts(event.target.value)}
                    />
                  </label>
                </>
              )}
            </fieldset>
            {inputError && (
              <p role="alert" className="red">
                {inputError}
              </p>
            )}
            <section
              className="risk-disclosure"
              aria-label="Pre-trade risk disclosure"
            >
              <div className="eyebrow">MAX LOSS SUMMARY · MODEL</div>
              <div className="max-loss">
                <span>Exact model max loss</span>
                <strong>
                  {maxLoss === undefined ? "—" : money(maxLoss, QUOTE_SCALE, maxLoss % 10000n === 0n ? 2 : 6)}
                </strong>
                <small>
                  {mode === "perp" && risk
                    ? `${percent(risk.maxLossBps)} of hypothetical collateral`
                    : binary
                      ? `${percent(binary.maxLossBps)} of premium`
                      : "Enter assumptions to calculate"}
                </small>
              </div>
              <p className="summary-exclusion">Network fees and rent are additional.</p>
            </section>
            <label className="ack">
              <input
                type="checkbox"
                disabled={!maxLoss || busy}
                checked={ack}
                onChange={(event) => setAck(event.target.checked)}
              />
              <span>
                I accept a model loss up to{" "}
                <b>
                  {maxLoss === undefined
                    ? "the full amount"
                    : money(maxLoss, QUOTE_SCALE, maxLoss % 10000n === 0n ? 2 : 6)}
                </b>
                . No execution guarantee.
              </span>
            </label>
            <button
              className="submit"
              disabled={!canRecord}
              onClick={() => void submit("open")}
            >
              {busy
                ? "Transaction in progress…"
                : mode === "event"
                  ? `Hypothetical premium model · not executable`
                  : `Record ${side === "long" ? "Long" : "Short"} Guard on Devnet`}{" "}
              <span>↗</span>
            </button>
            {costError && (
              <p role="alert" className="red footnote">
                {costError}
              </p>
            )}
            <p className="ticket-reason">
              {versionError ??
                (mode === "event"
                  ? "Premium scenario above is a separate hypothetical model. Funded SOL escrow controls are below."
                  : market !== "SOL/USD"
                    ? "BTC and ETH are reference-only. Mandate pins SOL/USD."
                    : replay
                      ? "Replay mode is read-only."
                      : prices.executionEligible !== true
                        ? "Execution unavailable: Mainnet reference prices do not validate a Devnet oracle account."
                      : (setup ??
                        (!connected
                          ? "Connect a wallet to create risk records."
                          : mandate?.revoked
                            ? "Protocol permanently revoked."
                            : mandate?.paused
                              ? "Protocol paused."
                              : leverage !== mandate?.maxLeverage
                                ? "Match the mandate leverage to record."
                                : !ack
                                  ? "Review and acknowledge the modeled loss."
                                  : status !== "FRESH"
                                    ? "Oracle not within live mandate bounds."
                                    : "Record only. Does not execute a trade.")))}
            </p>
            <details className="ticket-details">
              <summary>Cost breakdown & scenario assumptions</summary>
              <div className="ticket-details-body">
                <p className="network-boundary">Mainnet reference prices never authorize Devnet execution. {selectedFeed ? (feedIsFresh ? "Anchor: current Pyth reference." : "Anchor: stale Pyth reference, not executable.") : "Anchor: editable $100 default assumption, not a market price."}</p>
                {setup && <p className="ticket-notice" role="status">{setup}</p>}
                <fieldset disabled={busy}>
                  {!selectedFeed && (
                    <label className="field">
                      Hypothetical entry price <span>USD · SIM ONLY</span>
                      <input
                        inputMode="decimal"
                        value={scenarioEntry}
                        placeholder="Enter scenario anchor"
                        onChange={(event) =>
                          setScenarioEntry(event.target.value)
                        }
                      />
                    </label>
                  )}
              <label className="field">
                Scenario fee / leg <span>bps · assumed, not a quote</span>
                <input
                  type="number"
                  min="0"
                  max="10000"
                  value={feeBps}
                  onChange={(event) => setFeeBps(Number(event.target.value))}
                />
              </label>
                  {mandate && (
                    <p className="footnote">
                      On-chain record uses mandate leverage{" "}
                      {mandate.maxLeverage}×, not a per-trade argument.
                      <button
                        className="text-button"
                        onClick={() => setLeverage(mandate.maxLeverage)}
                      >
                        Use mandate leverage
                      </button>
                    </p>
                  )}
                </fieldset>
              <dl>
                <dt>Liquidation / zero-equity model</dt>
                <dd>
                  {mode === "perp" && risk
                    ? money(risk.liquidation, PRICE_SCALE)
                    : "N/A"}
                </dd>
                <dt>Protected {side === "long" ? "Floor" : "Ceiling"} Price</dt>
                <dd className="teal">
                  {mode === "perp" && risk
                    ? money(risk.guard, PRICE_SCALE)
                    : "N/A"}
                </dd>
                <dt>Stop-to-Liquidation Buffer</dt>
                <dd>{mode === "perp" && risk ? money(side === "long" ? risk.guard - risk.liquidation : risk.liquidation - risk.guard, PRICE_SCALE) : "N/A"}</dd>
                <dt>
                  {mode === "perp"
                    ? "Open + close scenario fees"
                    : "Scenario purchase fee"}
                </dt>
                <dd>
                  {mode === "perp" && risk
                    ? money(risk.openFee + risk.closeFee)
                    : binary
                      ? money(binary.fees)
                      : "—"}
                </dd>
                <dt>Scenario slippage reserve</dt>
                <dd>
                  {risk && mode === "perp" ? money(risk.slippage) : "N/A"}
                </dd>
                <dt>Network fee / account rent</dt>
                <dd>
                  {nativeCosts
                    ? `${nativeCosts.fee.toString()} + ${nativeCosts.rent.toString()} lamports`
                    : costError
                      ? "Estimate failed"
                      : "Connect + enter ticket to estimate"}
                </dd>
                <dt>Oracle reference price</dt>
                <dd className={status === "FRESH" ? "" : "stale"}>
                  {solFeed ? priceLabel(solFeed) : "Unavailable"}
                </dd>
                <dt>Oracle used / age</dt>
                <dd className={status === "FRESH" ? "teal" : "red"}>
                  {status === "FRESH"
                    ? "FRESH"
                    : status === "WIDE_CONFIDENCE_REFUSED"
                      ? "WIDE"
                      : "REFUSED"}
                  {solFeed
                    ? ` · ${Math.max(0, now - solFeed.publishTime)}s`
                    : ""}
                </dd>
              </dl>
              <p className="footnote">
                {mode === "perp"
                  ? "Loss = collateral + both scenario fees + slippage reserve. Native network fees and rent are separate; USD conversion requires a live SOL price. Percentage is rounded up. Liquidation is a hypothetical zero-equity boundary, not a program field. Guard records assume stop-level fills."
                  : "Max loss = all premium paid + scenario fee. Binary liquidation is N/A. This premium model is hypothetical, not the funded SOL escrow below."}
              </p>
              </div>
            </details>
            <ProtocolActions client={client} signer={connected?.signer ?? undefined} disabled={busy||replay||!rpcConfigured||Boolean(versionError)} positions={positions} onChange={async()=>{await refresh();await loadPositions();}} event={mode==="event"} side={outcome}/>
          </aside>
        </div>
        <section
          id="records"
          className={`panel records ${tab === "audit" ? "receipt-drawer" : ""}`}
        >
          <div className="records-head">
            {tab === "audit" && (
              <button
                aria-label="Close receipt drawer"
                onClick={() => {
                  setTab("positions");
                  setReplay(false);
                }}
              >
                ✕
              </button>
            )}
            <div className="tabs">
              <button
                aria-pressed={tab === "positions"}
                onClick={() => setTab("positions")}
              >
                Positions / risk records{" "}
                <span>{connected ? positions.length : "—"}</span>
              </button>
              <button
                aria-pressed={tab === "audit"}
                onClick={() => {
                  setTab("audit");
                  if (!receipts) void loadReplay();
                }}
              >
                Receipts & audit ↗
              </button>
            </div>
            <button
              onClick={() =>
                tab === "positions" ? void loadPositions() : void loadReplay()
              }
              disabled={busy}
            >
              ↻ Refresh
            </button>
          </div>
          {tab === "positions" ? (
            <>
              {positions.length ? (
                <div className="position-grid">
                  {positions.map((position) => (
                    <article key={position.address}>
                      <b>
                        {position.side === 0 ? "LONG" : "SHORT"} / SOL · #
                        {position.positionId.toString()}
                      </b>
                      <dl>
                        <dt>Status</dt>
                        <dd>
                          {position.status === 0
                            ? "Open"
                            : position.status === 1
                              ? "Stopped"
                              : "Hedged"}
                        </dd>
                        <dt>Recorded size · raw quote units</dt>
                        <dd>{position.size.toString()}</dd>
                        <dt>Entry</dt>
                        <dd>{money(position.entryPrice, PRICE_SCALE)}</dd>
                        <dt>Stop</dt>
                        <dd>{money(position.stopLossPrice, PRICE_SCALE)}</dd>
                      </dl>
                      <a
                        href={`https://solscan.io/account/${position.address}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {position.address.slice(0, 6)}…
                        {position.address.slice(-6)} ↗
                      </a>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty">
                  <span>▤</span>
                  <h3>Your exposure, without the guesswork.</h3>
                  <p>{positionState}</p>
                  <small>No portfolio balance or PnL is invented.</small>
                </div>
              )}
            </>
          ) : (
            <div className="audit-content">
              <div>
                <span className="eyebrow">REAL FAILURE &gt; FAKE SUCCESS</span>
                <h3>{receipts?.status ?? "Loading receipt verification…"}</h3>
                <p>
                  {receipts?.reason ??
                    "Supplied historical receipts are not live activity. RPC verification requires the program invocation, slot and exact expected outcome to match. Expected refusals are valid proofs, not successful trades."}
                </p>
                <code>{AEGIS_GUARD_PROGRAM_ADDRESS}</code>
                <p>
                  {receipts?.proofCount ?? 0} supplied proofs ·{" "}
                  {receipts?.verifiedCount ?? 0} RPC-reverified this check.
                  Source generated {receipts?.sourceGeneratedAtUtc ?? "unknown"}
                  .
                </p>
              </div>
              {receipts?.proofs.map((proof) => (
                <article
                  className="proof"
                  key={`${proof.name}-${proof.signature}`}
                >
                  <b>
                    {proof.verified
                      ? "✓ RPC verified"
                      : "◷ Supplied / not RPC verified"}{" "}
                    · {proof.name}
                  </b>
                  <p>
                    Expected {proof.expect} · supplied result{" "}
                    {proof.sourceObserved ?? "unknown"} · RPC result{" "}
                    {proof.observed} · slot {proof.slot ?? "pending"} ·{" "}
                    {proof.blockTimeUtc ?? "time unavailable"}
                  </p>
                  {proof.signature && (
                    <a
                      href={`https://solscan.io/tx/${proof.signature}?cluster=devnet`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {proof.signature} ↗
                    </a>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
        {(transactionStage || transactionError || transactionSignature) && (
          <section className="panel transaction-status" aria-live="polite">
            <b>{transactionStage}</b>
            {transactionSignature && (
              <a
                href={`https://solscan.io/tx/${transactionSignature}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
              >
                {transactionSignature} ↗
              </a>
            )}
            {transactionError && (
              <p role="alert" className="red">
                {transactionError}
              </p>
            )}
          </section>
        )}
        <section className="truth-note">
          <span>◇</span>
          <p>
            <b>Know what is on-chain.</b> Perpetual guards are risk records, not external trades or guaranteed stop fills.
            Standalone binaries escrow SOL: wins return stake only; losses forfeit it to the mandate. Global Halt permanently revokes the mandate
            authority; it does not close positions. Halt scope: global mandate;
            slippage N/A; network fees estimated by RPC before signing. Your
            decoded records:{" "}
            {connected ? positions.length : "wallet not connected"}.
          </p>
          <span className="badge">CONTRACT v1.0.1</span>
        </section>
      </main>
      <footer>
        <span>
          <span className="dot" /> AEGIS-PERP <span className="muted">/</span>{" "}
          fariztiger
        </span>
        <span>Risk records + SOL binary escrow. Transparent by default.</span>
        <span>Solana Devnet · Not financial advice</span>
      </footer>
    </div>
  );
}

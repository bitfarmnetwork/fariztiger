"use client";
import { useEffect, useState } from "react";
import { oracleStatus, type Feed, type OraclePolicy } from "../lib/oracle";
export function OracleBanner({
  feed,
  policy,
  connected,
  detail,
}: {
  feed?: Feed;
  policy: OraclePolicy | null;
  connected: boolean;
  detail?: string | null;
}) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  const status = oracleStatus(feed, policy, now, connected);
  if (status === "FRESH")
    return (
      <div role="status" className="oracle-banner good">
        <span className="dot" />
        Mainnet Pyth reference within mandate bounds{" "}
        <span>Reference only · binary escrow validates a separate Devnet oracle</span>
      </div>
    );
  return (
    <div role="alert" className="oracle-banner bad">
      <b>⚠ {status}</b>
      <span>
        {detail ??
          (feed
            ? `Last Pyth update ${Math.max(0, now - feed.publishTime)}s ago. Oracle-gated actions refused; owner close remains independent.`
            : "Awaiting verified mandate policy and first fresh Pyth update. Oracle-gated actions refused; owner close remains independent.")}
      </span>
    </div>
  );
}

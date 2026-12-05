"use client";
import { createClient } from "@solana/kit";
import { walletSigner } from "@solana/kit-plugin-wallet";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { ClientProvider } from "@solana/react";
import type { ReactNode } from "react";
export const client = createClient()
  .use(
    walletSigner({ chain: "solana:devnet", autoConnect: false, storage: null }),
  )
  .use(
    solanaRpc({
      rpcUrl:
        process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
        "https://api.devnet.solana.com",
      transactionConfig: { version: 1 },
    }),
  );
export type AppClient = Awaited<typeof client>;
export function Providers({ children }: { children: ReactNode }) {
  return <ClientProvider client={client}>{children}</ClientProvider>;
}

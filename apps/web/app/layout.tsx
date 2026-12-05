import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";
import "./clay.css";
import "./readability.css";
import "./layout-lock.css";
export const metadata: Metadata = {
  title: "AEGIS-PERP | Risk before reward",
  description:
    "Solana Devnet risk records and SOL binary escrow. Validated Pyth references and explicitly simulated stress testing.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/space-grotesk-variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous"/>
        <link rel="preload" href="/fonts/jetbrains-mono-variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous"/>
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

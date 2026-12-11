"use client";

import { createConfig, http } from "wagmi";
import { baseSepolia, foundry } from "wagmi/chains";
import { injected } from "wagmi/connectors";

const localRpc = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545";

export const wagmiConfig = createConfig({
  chains: [foundry, baseSepolia],
  connectors: [injected()],
  transports: {
    [foundry.id]: http(localRpc),
    [baseSepolia.id]: http("https://sepolia.base.org"),
  },
  ssr: true,
});

export const AGENT_STATUS_LABELS: Record<
  number,
  { label: string; badgeClass: string; summary: string }
> = {
  0: {
    label: "Active",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    summary: "Operating normally under full policy caps.",
  },
  1: {
    label: "Paused",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    summary: "Config hash changed. Blocked until owner re-delegates.",
  },
  2: {
    label: "Watch",
    badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    summary: "Strike 1 active. Per-tx and daily caps halved.",
  },
  3: {
    label: "Suspended",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    summary: "Strike 3 active. Globally blocked across all wallets.",
  },
};

export function explorerTxUrl(base: string, txHash: string): string {
  const clean = base.replace(/\/$/, "");
  return `${clean}/tx/${txHash}`;
}

export function shortHash(value: string): string {
  if (value.length < 14) return value;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

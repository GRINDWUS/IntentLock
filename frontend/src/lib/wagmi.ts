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
  { label: string; badgeClass: string; dotClass: string; summary: string }
> = {
  0: {
    label: "Active",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
    summary: "Operating normally under full policy caps.",
  },
  1: {
    label: "Paused",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    summary: "Runtime config hash changed. Blocked until owner re-delegates.",
  },
  2: {
    label: "Watch",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    summary: "Strike 1 active. Per-tx and daily caps halved to 25.00 mUSDC.",
  },
  3: {
    label: "Suspended",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
    summary: "Strike 3 active. Globally blocked across all wallets.",
  },
};

export const REVOKED_STATUS = {
  label: "Revoked",
  badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  dotClass: "bg-rose-600",
  summary: "Delegation and CMS credential revoked by owner.",
};

export function explorerTxUrl(base: string, txHash: string): string {
  const clean = base.replace(/\/$/, "");
  return `${clean}/tx/${txHash}`;
}

export function shortHash(value: string): string {
  if (value.length < 14) return value;
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function formatCountdown(deadlineUnix: number, nowUnix: number): string {
  const remaining = Math.max(0, deadlineUnix - nowUnix);
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

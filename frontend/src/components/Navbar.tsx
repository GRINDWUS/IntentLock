"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldCheck, Wallet } from "lucide-react";
import { useAccount, useConnect, useDisconnect, useReadContract } from "wagmi";
import { AGENT_REGISTRY_ABI } from "@/lib/abis";
import { api, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, REVOKED_STATUS, shortHash } from "@/lib/wagmi";

const LINKS = [
  { href: "/mandate", label: "Mandate" },
  { href: "/delegations", label: "Delegations" },
  { href: "/approvals", label: "Approvals" },
  { href: "/activity", label: "Activity" },
  { href: "/demo", label: "90s Demo" },
];

export function Navbar() {
  const pathname = usePathname();
  const { address, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const [cfg, setCfg] = useState<PublicConfig | null>(null);

  useEffect(() => {
    api.getConfig().then(setCfg).catch(() => {});
  }, []);

  const { data: statusRaw } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "status",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg), refetchInterval: 3000 },
  });

  const { data: activeDelId } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "activeDelegationId",
    args: cfg && address ? [address, cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg && address), refetchInterval: 3000 },
  });

  const zeroBytes = `0x${"0".repeat(64)}`;
  const isRevoked =
    Boolean(isConnected && cfg) &&
    statusRaw !== undefined &&
    Number(statusRaw) === 0 &&
    activeDelId === zeroBytes;

  const statusNum = Number(statusRaw ?? 0);
  const statusInfo = isRevoked
    ? REVOKED_STATUS
    : (AGENT_STATUS_LABELS[statusNum] ?? AGENT_STATUS_LABELS[0]);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left: Wordmark + Network Badge */}
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-slate-900" strokeWidth={1.5} />
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            IntentLock
          </span>
          <span className="hidden items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 sm:inline-flex">
            Base Sepolia · 84532
          </span>
        </Link>

        {/* Center: Clean Text Nav */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                  active
                    ? "bg-slate-100 font-medium text-slate-900"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Agent Status Pill + Wallet */}
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:inline-flex ${statusInfo.badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
            {statusInfo.label}
          </span>

          {isConnected && address ? (
            <button
              onClick={() => disconnect()}
              className="btn-secondary px-3 py-1.5 font-mono text-xs"
              title="Disconnect wallet"
            >
              <Wallet className="h-4 w-4 text-slate-500" strokeWidth={1.5} />
              {shortHash(address)}
            </button>
          ) : (
            <button
              onClick={() => connect({ connector: connectors[0] })}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Wallet className="h-4 w-4" strokeWidth={1.5} />
              Connect Wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

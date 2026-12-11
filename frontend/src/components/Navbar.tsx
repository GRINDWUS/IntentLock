"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, Wallet } from "lucide-react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { shortHash } from "@/lib/wagmi";

const LINKS = [
  { href: "/", label: "Overview" },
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

  return (
    <header className="sticky top-0 z-40 border-b border-borderline bg-ink/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-bold text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span>IntentLock</span>
          <span className="hidden rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 sm:inline">
            Base Sepolia / Local
          </span>
        </Link>

        <nav className="flex items-center gap-1 overflow-x-auto">
          {LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div>
          {isConnected && address ? (
            <button onClick={() => disconnect()} className="btn-secondary py-1.5 text-xs">
              <Wallet className="h-3.5 w-3.5 text-emerald-400" />
              {shortHash(address)}
            </button>
          ) : (
            <button
              onClick={() => connect({ connector: connectors[0] })}
              className="btn-primary py-1.5 text-xs"
            >
              <Wallet className="h-3.5 w-3.5" />
              Connect Wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  FileText,
  KeyRound,
  Play,
  ShieldCheck,
} from "lucide-react";
import { useReadContract } from "wagmi";
import { AGENT_REGISTRY_ABI, INTENT_WALLET_ABI } from "@/lib/abis";
import { api, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS } from "@/lib/wagmi";

export default function HomePage() {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .getConfig()
      .then(setCfg)
      .catch((e: Error) => setErr(e.message));
  }, []);

  const { data: statusRaw } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "status",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: violationsRaw } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "violationCount",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: spentTodayRaw } = useReadContract({
    address: cfg?.contracts.intentWallet,
    abi: INTENT_WALLET_ABI,
    functionName: "spentToday",
    query: { enabled: Boolean(cfg) },
  });

  const statusNum = Number(statusRaw ?? 0);
  const statusInfo = AGENT_STATUS_LABELS[statusNum] ?? AGENT_STATUS_LABELS[0];
  const spentTodayUsdc = spentTodayRaw ? Number(spentTodayRaw) / 1e6 : 0;

  return (
    <div className="space-y-8">
      <section className="card border-sky-500/30 bg-gradient-to-br from-panel via-panel to-sky-950/40">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zero-Trust AI Wallet Firewall · Testnet Prototype
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Your AI can propose trades.{" "}
              <span className="text-sky-400">It can never break your rules.</span>
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              IntentLock pairs Soulverse identity (SoulID, consent-gated SoulScan,
              and CMS credentials) with an on-chain Solidity firewall. Every swap
              requires your EIP-712 signature, stays inside your daily cap, and
              automatically pauses or suspends misbehaving agents.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link href="/demo" className="btn-primary">
                <Play className="h-4 w-4" />
                Launch 90-Second Demo
              </Link>
              <Link href="/mandate" className="btn-secondary">
                Create Spending Rule
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="grid min-w-[260px] gap-3 rounded-2xl border border-borderline bg-ink/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Agent Status</span>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-semibold ${statusInfo.badgeClass}`}
              >
                {statusInfo.label}
              </span>
            </div>
            <p className="text-xs text-slate-400">{statusInfo.summary}</p>
            <div className="grid grid-cols-2 gap-3 border-t border-borderline pt-3">
              <div>
                <div className="text-[11px] text-slate-400">Spent Today</div>
                <div className="text-lg font-semibold text-white">
                  {spentTodayUsdc.toFixed(2)}{" "}
                  <span className="text-xs font-normal text-slate-400">mUSDC</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">On-Chain Strikes</div>
                <div className="text-lg font-semibold text-white">
                  {Number(violationsRaw ?? 0)}{" "}
                  <span className="text-xs font-normal text-slate-400">/ 3</span>
                </div>
              </div>
            </div>
            {err && (
              <p className="rounded-lg bg-rose-500/10 p-2 text-xs text-rose-300">
                Backend offline: {err}
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Link href="/mandate" className="card group transition hover:border-sky-500/50">
          <FileText className="mb-3 h-6 w-6 text-sky-400" />
          <h2 className="font-semibold text-white group-hover:text-sky-300">
            Mandate Rules
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Write a plain-English limit and compile it into strict, hash-verified
            policy rules.
          </p>
        </Link>

        <Link href="/delegations" className="card group transition hover:border-sky-500/50">
          <KeyRound className="mb-3 h-6 w-6 text-emerald-400" />
          <h2 className="font-semibold text-white group-hover:text-sky-300">
            Delegations
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Verify with SoulID + consent-gated SoulScan, issue a CMS credential,
            or revoke in one tap.
          </p>
        </Link>

        <Link href="/approvals" className="card group transition hover:border-sky-500/50">
          <CheckCircle2 className="mb-3 h-6 w-6 text-amber-400" />
          <h2 className="font-semibold text-white group-hover:text-sky-300">
            Approvals
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Review readable EIP-712 swap cards and sign with your wallet. No raw
            hex required.
          </p>
        </Link>

        <Link href="/activity" className="card group transition hover:border-sky-500/50">
          <Activity className="mb-3 h-6 w-6 text-purple-400" />
          <h2 className="font-semibold text-white group-hover:text-sky-300">
            Audit Log
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Track every approved swap, blocked prompt injection, Watch strike, and
            explorer link.
          </p>
        </Link>
      </section>

      <section className="card">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
          Active Security Guarantees
        </h3>
        <div className="grid gap-3 text-sm text-slate-300 md:grid-cols-3">
          <div className="rounded-xl border border-borderline bg-ink/50 p-3.5">
            <div className="font-medium text-white">Human-in-the-Loop</div>
            <p className="mt-1 text-xs text-slate-400">
              AI planners never hold private keys or approve token transfers. Every
              swap requires your wallet signature.
            </p>
          </div>
          <div className="rounded-xl border border-borderline bg-ink/50 p-3.5">
            <div className="font-medium text-white">Config Drift Protection</div>
            <p className="mt-1 text-xs text-slate-400">
              Silent vendor prompt or model changes alter configHash and pause the
              agent until you re-delegate.
            </p>
          </div>
          <div className="rounded-xl border border-borderline bg-ink/50 p-3.5">
            <div className="font-medium text-white">Graduated On-Chain Enforcement</div>
            <p className="mt-1 text-xs text-slate-400">
              Strike 1 halves caps (Watch). Strike 3 globally suspends the agent
              across every IntentLock wallet.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

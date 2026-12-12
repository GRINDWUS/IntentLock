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
import { AGENT_STATUS_LABELS, shortHash } from "@/lib/wagmi";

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
  const effectiveCap = statusNum === 2 ? 25 : 50;
  const capPct = Math.min(100, (spentTodayUsdc / effectiveCap) * 100);
  const strikes = Math.min(Number(violationsRaw ?? 0), 3);

  return (
    <div className="space-y-6">
      {/* Main Hero & Live Status Strip */}
      <section className="panel grid gap-6 p-6 lg:grid-cols-3 lg:items-center">
        <div className="space-y-3 lg:col-span-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
            <ShieldCheck className="h-4 w-4 text-slate-700" strokeWidth={1.5} />
            On-Chain Intent Firewall · Testnet Prototype
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Your AI can propose swaps. It can never break your rules.
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-500 sm:text-base">
            IntentLock pairs Soulverse identity (SoulID, consent-gated SoulScan,
            and CMS credentials) with a Solidity firewall on Base Sepolia. Every
            fund movement requires your explicit approval, obeys daily caps, and
            pauses or suspends misbehaving agents on-chain.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/demo" className="btn-primary">
              <Play className="h-4 w-4" strokeWidth={1.5} />
              Launch 90s Demo
            </Link>
            <Link href="/mandate" className="btn-secondary">
              Create Spending Rule
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Agent Status</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusInfo.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
              {statusInfo.label}
            </span>
          </div>
          <p className="text-xs text-slate-500">{statusInfo.summary}</p>

          <div className="space-y-1.5 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Daily Cap Used</span>
              <span className="font-mono font-medium tabular-nums text-slate-900">
                {spentTodayUsdc.toFixed(2)} / {effectiveCap.toFixed(2)} mUSDC
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all ${
                  statusNum === 2 ? "bg-amber-500" : statusNum === 3 ? "bg-rose-600" : "bg-emerald-500"
                }`}
                style={{ width: `${capPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
            <div>
              <div className="text-xs text-slate-500">Strikes</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                {strikes} / 3
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Agent Address</div>
              <div className="mt-0.5 font-mono text-xs font-medium text-slate-700">
                {cfg ? shortHash(cfg.agentAddress) : "—"}
              </div>
            </div>
          </div>

          {err && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              Backend offline: {err}
            </div>
          )}
        </div>
      </section>

      {/* Navigation Directory (Clean Hairline Divided Row) */}
      <section className="panel divide-y divide-slate-200 md:grid md:grid-cols-4 md:divide-x md:divide-y-0">
        <Link href="/mandate" className="group block p-5 transition-colors hover:bg-slate-50">
          <FileText className="mb-2.5 h-5 w-5 text-slate-700" strokeWidth={1.5} />
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Mandate Rules
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Write a plain-English spending limit and compile it into strict,
            hash-bound rules.
          </p>
        </Link>

        <Link href="/delegations" className="group block p-5 transition-colors hover:bg-slate-50">
          <KeyRound className="mb-2.5 h-5 w-5 text-slate-700" strokeWidth={1.5} />
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Delegations
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Verify with SoulID + SoulScan, issue a CMS credential, or revoke
            immediately.
          </p>
        </Link>

        <Link href="/approvals" className="group block p-5 transition-colors hover:bg-slate-50">
          <CheckCircle2 className="mb-2.5 h-5 w-5 text-slate-700" strokeWidth={1.5} />
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Approvals
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Review plain-English swap requests and approve or decline with your
            wallet.
          </p>
        </Link>

        <Link href="/activity" className="group block p-5 transition-colors hover:bg-slate-50">
          <Activity className="mb-2.5 h-5 w-5 text-slate-700" strokeWidth={1.5} />
          <h2 className="text-sm font-semibold tracking-tight text-slate-900">
            Activity Log
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Inspect every allowed swap, blocked injection, strike, and tx hash.
          </p>
        </Link>
      </section>

      {/* Security Guarantees */}
      <section className="panel p-5">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Security Guarantees Enforced On-Chain
        </h3>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Zero-Trust AI Planner
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              The LLM never holds private keys or approves token transfers. Every
              execution requires human wallet approval.
            </p>
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Silent Prompt Drift Lock
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Any vendor prompt or model change alters{" "}
              <span className="font-mono text-slate-700">configHash</span> and
              pauses the agent until re-delegated.
            </p>
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">
              3-Strike Graduated Enforcement
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Strike 1 halves daily caps (Watch). Strike 3 suspends the agent
              globally across all IntentLock wallets.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

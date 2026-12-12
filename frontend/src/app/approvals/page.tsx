"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, ExternalLink, ShieldAlert, XCircle } from "lucide-react";
import { useAccount, useSignTypedData, useWriteContract } from "wagmi";
import { INTENT_EIP712_TYPES, INTENT_WALLET_ABI } from "@/lib/abis";
import { api, ProposalItem, PublicConfig } from "@/lib/api";
import { explorerTxUrl, formatCountdown, shortHash } from "@/lib/wagmi";

export default function ApprovalsPage() {
  const { isConnected } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refresh() {
    const [c, p] = await Promise.all([api.getConfig(), api.getProposals()]);
    setCfg(c);
    setProposals(p);
  }

  useEffect(() => {
    refresh().catch(() => {});
    const timer = setInterval(() => setNowUnix(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleApprove(item: ProposalItem) {
    if (!cfg || !isConnected) return;
    setErr(null);
    setMsg(null);
    setBusyId(item.id);
    try {
      const userSig = await signTypedDataAsync({
        domain: {
          name: "IntentLock",
          version: "1",
          chainId: cfg.chainId,
          verifyingContract: cfg.contracts.intentWallet,
        },
        types: INTENT_EIP712_TYPES,
        primaryType: "Intent",
        message: {
          agent: item.intent.agent,
          policyHash: item.intent.policyHash,
          configHash: item.intent.configHash,
          action: item.intent.action,
          tokenIn: item.intent.tokenIn,
          tokenOut: item.intent.tokenOut,
          amountIn: BigInt(item.intent.amountIn),
          minAmountOut: BigInt(item.intent.minAmountOut),
          nonce: BigInt(item.intent.nonce),
          deadline: BigInt(item.intent.deadline),
        },
      });

      const txHash = await writeContractAsync({
        address: cfg.contracts.intentWallet,
        abi: INTENT_WALLET_ABI,
        functionName: "executeIntent",
        args: [
          {
            agent: item.intent.agent,
            policyHash: item.intent.policyHash,
            configHash: item.intent.configHash,
            action: item.intent.action,
            tokenIn: item.intent.tokenIn,
            tokenOut: item.intent.tokenOut,
            amountIn: BigInt(item.intent.amountIn),
            minAmountOut: BigInt(item.intent.minAmountOut),
            nonce: BigInt(item.intent.nonce),
            deadline: BigInt(item.intent.deadline),
          },
          {
            allowedTokensIn: item.policy.allowedTokensIn,
            allowedTokensOut: item.policy.allowedTokensOut,
            allowedTarget: item.policy.allowedTarget,
            maxPerTx: BigInt(item.policy.maxPerTx),
            maxPerDay: BigInt(item.policy.maxPerDay),
            expiry: BigInt(item.policy.expiry),
          },
          userSig,
          item.agentSig,
        ],
      });

      await api.logActivity({
        eventType: "intent_executed",
        severity: "success",
        title: `Approved swap executed: ${item.humanLabel}`,
        detail: "Owner approval verified on-chain; token allowance reset to 0.",
        txHash,
        proposalId: item.id,
        proposalStatus: "executed",
      });
      setMsg(`Executed ${item.humanLabel}.`);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(item: ProposalItem) {
    setBusyId(item.id);
    try {
      await api.logActivity({
        eventType: "intent_declined",
        severity: "warning",
        title: `Proposal declined by owner: ${item.humanLabel}`,
        detail: "Owner declined this swap request.",
        proposalId: item.id,
        proposalStatus: "declined",
      });
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Readable Approvals
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Every fund-moving swap requires your wallet approval on plain-English
          fields. Blocked proposals are clearly flagged.
        </p>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 font-mono text-xs text-rose-700">
          ON-CHAIN REJECTED: {err}
        </div>
      )}

      {proposals.length === 0 ? (
        <div className="panel p-8 text-center text-sm text-slate-500">
          No swap proposals yet. Run a scene from the{" "}
          <Link href="/demo" className="font-medium text-slate-900 underline">
            90s Demo
          </Link>{" "}
          to generate one.
        </div>
      ) : (
        <div className="panel divide-y divide-slate-200">
          {proposals.map((item) => {
            const isPending = item.status === "pending_approval";
            const amountUsdc = (item.intent.amountIn / 1e6).toFixed(2);
            const isBlocked = item.status === "blocked";
            const isExecuted = item.status === "executed";
            return (
              <div
                key={item.id}
                className={`space-y-3 p-5 ${isBlocked ? "bg-rose-50/40" : "bg-white"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {item.allowed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={1.5} />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-rose-600" strokeWidth={1.5} />
                      )}
                      <h2 className="text-sm font-semibold text-slate-900">
                        {item.humanLabel}
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500">{item.rationale}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      isExecuted
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : isBlocked
                        ? "border-rose-200 bg-rose-50 font-mono text-rose-700"
                        : item.status === "declined"
                        ? "border-slate-200 bg-slate-100 text-slate-600"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    {item.errorCode
                      ? `REJECTED: ${item.errorCode}`
                      : item.status.replace("_", " ")}
                  </span>
                </div>

                <div className="grid gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                    <span className="text-slate-500">Amount In: </span>
                    <span className="font-mono font-medium tabular-nums text-slate-900">
                      {amountUsdc} mUSDC
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                    <Clock className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.5} />
                    <span className="text-slate-500">Deadline: </span>
                    <span className="font-mono font-medium tabular-nums text-slate-900">
                      {formatCountdown(item.intent.deadline, nowUnix)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                    <span className="text-slate-500">Scenario: </span>
                    <span className="font-mono text-slate-900">{item.scenario}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {item.txHash && cfg ? (
                    <a
                      href={explorerTxUrl(cfg.explorerBaseUrl, item.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700 hover:underline"
                    >
                      {shortHash(item.txHash)}
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </a>
                  ) : (
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      nonce #{item.intent.nonce} · attribution-only agent sig
                    </span>
                  )}

                  {isPending && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleDecline(item)}
                        disabled={busyId === item.id}
                        className="btn-secondary py-1.5 text-xs"
                      >
                        <XCircle className="h-4 w-4" strokeWidth={1.5} />
                        Decline
                      </button>
                      <button
                        onClick={() => handleApprove(item)}
                        disabled={!isConnected || busyId === item.id}
                        className="btn-primary py-1.5 text-xs"
                      >
                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                        {busyId === item.id
                          ? "Approving..."
                          : `Approve ${Number(amountUsdc)} mUSDC → WETH`}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

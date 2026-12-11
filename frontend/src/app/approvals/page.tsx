"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, ShieldAlert, XCircle } from "lucide-react";
import { useAccount, useSignTypedData, useWriteContract } from "wagmi";
import { INTENT_EIP712_TYPES, INTENT_WALLET_ABI } from "@/lib/abis";
import { api, ProposalItem, PublicConfig } from "@/lib/api";
import { explorerTxUrl, shortHash } from "@/lib/wagmi";

export default function ApprovalsPage() {
  const { isConnected } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refresh() {
    const [c, p] = await Promise.all([api.getConfig(), api.getProposals()]);
    setCfg(c);
    setProposals(p);
  }

  useEffect(() => {
    refresh().catch(() => {});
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
        title: `Swap executed: ${item.humanLabel}`,
        detail: "Verified EIP-712 user signature + agent attribution + on-chain policy.",
        txHash,
        proposalId: item.id,
        proposalStatus: "executed",
      });
      setMsg(`Executed ${item.humanLabel}!`);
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
        detail: "Owner chose not to sign this swap.",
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
        <h1 className="text-2xl font-bold text-white">Readable Approvals</h1>
        <p className="mt-1 text-sm text-slate-400">
          Every fund-moving swap requires your human EIP-712 signature on plain-English
          fields. Blocked proposals are clearly flagged.
        </p>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          On-chain check / wallet error: {err}
        </div>
      )}

      {proposals.length === 0 ? (
        <div className="card text-center text-sm text-slate-400">
          No proposals yet. Run a scenario from the{" "}
          <a href="/demo" className="text-sky-400 underline">
            90-second Demo page
          </a>{" "}
          to generate one.
        </div>
      ) : (
        <div className="space-y-4">
          {proposals.map((item) => {
            const isPending = item.status === "pending_approval";
            return (
              <div
                key={item.id}
                className={`card space-y-3 ${
                  item.allowed ? "border-borderline" : "border-rose-500/40"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      {item.allowed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-rose-400" />
                      )}
                      <h2 className="font-semibold text-white">{item.humanLabel}</h2>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{item.rationale}</p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      item.status === "executed"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : item.status === "blocked"
                        ? "bg-rose-500/15 text-rose-300"
                        : item.status === "declined"
                        ? "bg-slate-700 text-slate-300"
                        : "bg-sky-500/15 text-sky-300"
                    }`}
                  >
                    {item.errorCode ? `Blocked: ${item.errorCode}` : item.status.replace("_", " ")}
                  </span>
                </div>

                <div className="grid gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-lg bg-ink/50 p-2.5">
                    <span className="text-slate-400">Amount In: </span>
                    <span className="font-medium text-white">
                      {item.intent.amountIn / 1e6} mUSDC
                    </span>
                  </div>
                  <div className="rounded-lg bg-ink/50 p-2.5">
                    <span className="text-slate-400">Expires: </span>
                    <span className="font-medium text-white">
                      {new Date(item.intent.deadline * 1000).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="rounded-lg bg-ink/50 p-2.5">
                    <span className="text-slate-400">Scenario: </span>
                    <span className="font-medium text-white">{item.scenario}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {item.txHash && cfg ? (
                    <a
                      href={explorerTxUrl(cfg.explorerBaseUrl, item.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:underline"
                    >
                      View tx {shortHash(item.txHash)}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Nonce #{item.intent.nonce} · Agent signed attribution only
                    </span>
                  )}

                  {isPending && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleDecline(item)}
                        disabled={busyId === item.id}
                        className="btn-secondary py-1.5 text-xs"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Decline
                      </button>
                      <button
                        onClick={() => handleApprove(item)}
                        disabled={!isConnected || busyId === item.id}
                        className="btn-primary py-1.5 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busyId === item.id ? "Signing..." : "Approve & Execute"}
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

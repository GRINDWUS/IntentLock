"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { useReadContract } from "wagmi";
import { AGENT_REGISTRY_ABI } from "@/lib/abis";
import { ActivityItem, api, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, explorerTxUrl, shortHash } from "@/lib/wagmi";

const SEVERITY_BADGE: Record<string, { label: string; badgeClass: string; dotClass: string }> = {
  info: {
    label: "Info",
    badgeClass: "border-slate-200 bg-slate-50 text-slate-700",
    dotClass: "bg-slate-400",
  },
  success: {
    label: "Allowed",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dotClass: "bg-emerald-500",
  },
  warning: {
    label: "Warning",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  danger: {
    label: "Blocked",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
    dotClass: "bg-rose-600",
  },
};

export default function ActivityPage() {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const [c, a] = await Promise.all([api.getConfig(), api.getActivity()]);
      setCfg(c);
      setItems(a);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, []);

  const { data: statusRaw } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "status",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: strikesRaw } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "violationCount",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const statusInfo =
    AGENT_STATUS_LABELS[Number(statusRaw ?? 0)] ?? AGENT_STATUS_LABELS[0];

  function copyHash(id: number, hash: string) {
    navigator.clipboard.writeText(hash).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Audit Activity
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Dense chronological log of Soulverse checks, approvals, blocked
            injections, and on-chain enforcement actions.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-medium tabular-nums ${statusInfo.badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
            {statusInfo.label} · {Math.min(Number(strikesRaw ?? 0), 3)} / 3
          </span>
          <button
            onClick={refresh}
            disabled={loading}
            className="btn-secondary py-1.5 text-xs"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.5}
            />
            Refresh
          </button>
        </div>
      </div>

      <div className="panel overflow-hidden">
        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No activity recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-4 py-2.5">State</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Detail</th>
                  <th className="px-4 py-2.5 text-right">Transaction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {items.map((item) => {
                  const sev = SEVERITY_BADGE[item.severity] || SEVERITY_BADGE.info;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-slate-500">
                        {new Date(item.createdAt * 1000).toLocaleTimeString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${sev.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${sev.dotClass}`} />
                          {sev.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                        {item.title}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 text-xs text-slate-500">
                        {item.detail}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {item.txHash && cfg ? (
                          <div className="inline-flex items-center gap-2 font-mono text-xs text-slate-700">
                            <span>{shortHash(item.txHash)}</span>
                            <button
                              onClick={() => copyHash(item.id, item.txHash!)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Copy transaction hash"
                              aria-label="Copy transaction hash"
                            >
                              {copiedId === item.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.5} />
                              ) : (
                                <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                              )}
                            </button>
                            <a
                              href={explorerTxUrl(cfg.explorerBaseUrl, item.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Open on Base Sepolia explorer"
                              aria-label="Open on explorer"
                            >
                              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </a>
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

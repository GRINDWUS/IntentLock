"use client";

import { useEffect, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useReadContract } from "wagmi";
import { AGENT_REGISTRY_ABI } from "@/lib/abis";
import { ActivityItem, api, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, explorerTxUrl, shortHash } from "@/lib/wagmi";

const SEVERITY_DOT: Record<string, string> = {
  info: "bg-sky-400",
  success: "bg-emerald-400",
  warning: "bg-amber-400",
  danger: "bg-rose-400",
};

export default function ActivityPage() {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(false);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Live Audit Activity</h1>
          <p className="mt-1 text-sm text-slate-400">
            Every Soulverse check, signed intent, blocked injection, and on-chain
            strike in chronological order.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusInfo.badgeClass}`}
          >
            {statusInfo.label} · {Number(strikesRaw ?? 0)} / 3 Strikes
          </span>
          <button onClick={refresh} disabled={loading} className="btn-secondary py-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card text-center text-sm text-slate-400">
          No activity recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="card flex items-start gap-3 py-4">
              <span
                className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                  SEVERITY_DOT[item.severity] || "bg-sky-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">{item.title}</h2>
                  <span className="text-[11px] text-slate-500">
                    {new Date(item.createdAt * 1000).toLocaleString()}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-400">{item.detail}</p>
                {item.txHash && cfg && (
                  <a
                    href={explorerTxUrl(cfg.explorerBaseUrl, item.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
                  >
                    Explorer: {shortHash(item.txHash)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

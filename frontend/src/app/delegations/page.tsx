"use client";

import { useEffect, useState } from "react";
import {
  BadgeCheck,
  KeyRound,
  ScanFace,
  ShieldOff,
  UserCheck,
} from "lucide-react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { SoulScanModal } from "@/components/SoulScanModal";
import { AGENT_REGISTRY_ABI } from "@/lib/abis";
import { api, CompiledMandate, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, shortHash } from "@/lib/wagmi";

export default function DelegationsPage() {
  const { address, isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [mandate, setMandate] = useState<CompiledMandate | null>(null);
  const [userDid, setUserDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [agentDid, setAgentDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [vc, setVc] = useState<{ credentialId: string; credentialHash: `0x${string}` } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.getConfig().then(setCfg).catch(() => {});
    const stored = localStorage.getItem("intentlock_mandate");
    if (stored) {
      setMandate(JSON.parse(stored) as CompiledMandate);
    }
  }, []);

  const { data: statusRaw, refetch: refetchStatus } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "status",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: activeDelId, refetch: refetchDel } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "activeDelegationId",
    args: cfg && address ? [address, cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg && address) },
  });

  async function handleSoulId() {
    if (!cfg || !address) return;
    setErr(null);
    setBusy("did");
    try {
      const [u, a] = await Promise.all([
        api.createDid("user", address),
        api.createDid("agent", cfg.agentAddress),
      ]);
      setUserDid(u);
      setAgentDid(a);
      setMsg("SoulIDs created for your wallet and the AI agent.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleConfirmSoulScan() {
    if (!userDid) return;
    setErr(null);
    setBusy("scan");
    try {
      const res = await api.runSoulScan(userDid.did, true);
      setLivenessPassed(res.passed);
      setModalOpen(false);
      setMsg("SoulScan liveness passed. Only boolean result stored (zero images).");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleIssueAndDelegate() {
    if (!cfg || !userDid || !agentDid || !livenessPassed) return;
    setErr(null);
    setBusy("delegate");
    try {
      let activeMandate = mandate;
      if (!activeMandate) {
        activeMandate = await api.compileMandate("Buy WETH with up to 50 mUSDC per day", 7);
        setMandate(activeMandate);
        localStorage.setItem("intentlock_mandate", JSON.stringify(activeMandate));
      }

      const issued = await api.issueVC({
        issuerDid: userDid.did,
        subjectDid: agentDid.did,
        policyHash: activeMandate.policyHash,
        configHash: activeMandate.configHash,
        expiry: activeMandate.policy.expiry,
      });
      setVc(issued);

      const txHash = await writeContractAsync({
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "delegate",
        args: [
          cfg.agentAddress,
          agentDid.didHash,
          activeMandate.policyHash,
          issued.credentialHash,
          activeMandate.configHash,
          BigInt(activeMandate.policy.expiry),
        ],
      });

      await api.logActivity({
        eventType: "delegation_registered",
        severity: "success",
        title: "Delegation registered on-chain",
        detail: "AgentRegistry.delegate bound agent DID, policyHash, configHash, and CMS credential.",
        txHash,
      });

      await refetchDel();
      await refetchStatus();
      setMsg("CMS Credential issued and delegation registered on-chain!");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleRevoke() {
    if (!cfg || !activeDelId || activeDelId === "0x" + "0".repeat(64)) return;
    setErr(null);
    setBusy("revoke");
    try {
      if (vc) {
        await api.revokeVC(vc.credentialId);
      }
      const txHash = await writeContractAsync({
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "revokeDelegation",
        args: [activeDelId],
      });
      await api.logActivity({
        eventType: "delegation_revoked",
        severity: "danger",
        title: "Kill Switch triggered — delegation revoked",
        detail: "Delegation revoked on-chain and CMS credential invalidated immediately.",
        txHash,
      });
      await refetchDel();
      setMsg("Revoked immediately! Any future proposal will be blocked.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const statusInfo = AGENT_STATUS_LABELS[Number(statusRaw ?? 0)] ?? AGENT_STATUS_LABELS[0];
  const hasActiveDel =
    Boolean(activeDelId) && activeDelId !== `0x${"0".repeat(64)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Identity & Delegations</h1>
          <p className="mt-1 text-sm text-slate-400">
            SoulID sign-in, consent-gated SoulScan liveness check, W3C CMS credential
            issuance, and 1-tap revocation.
          </p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusInfo.badgeClass}`}>
          Agent: {statusInfo.label}
        </span>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          {err}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card space-y-3">
          <div className="flex items-center gap-2 text-sky-400">
            <UserCheck className="h-5 w-5" />
            <h2 className="font-semibold text-white">1. SoulID Sign-In</h2>
          </div>
          <p className="text-xs text-slate-400">
            Creates decentralized IDs for both your human wallet and your AI agent.
          </p>
          <button
            onClick={handleSoulId}
            disabled={!isConnected || busy === "did"}
            className="btn-primary w-full"
          >
            {userDid ? "SoulIDs Ready" : busy === "did" ? "Creating..." : "Create SoulIDs"}
          </button>
          {userDid && (
            <div className="space-y-1 rounded-lg bg-ink/50 p-2.5 text-[11px] text-slate-300">
              <div>User: {userDid.did}</div>
              <div>Agent: {agentDid?.did}</div>
            </div>
          )}
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-2 text-amber-400">
            <ScanFace className="h-5 w-5" />
            <h2 className="font-semibold text-white">2. SoulScan Liveness</h2>
          </div>
          <p className="text-xs text-slate-400">
            Consent-gated human check. Zero face images stored — boolean result only.
          </p>
          <button
            onClick={() => setModalOpen(true)}
            disabled={!userDid}
            className="btn-secondary w-full"
          >
            {livenessPassed ? "Liveness Verified" : "Open Consent Check"}
          </button>
          {livenessPassed && (
            <div className="rounded-lg bg-emerald-500/10 p-2 text-xs text-emerald-300">
              Verified (biometricStored: false)
            </div>
          )}
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-2 text-emerald-400">
            <BadgeCheck className="h-5 w-5" />
            <h2 className="font-semibold text-white">3. Issue VC & Delegate</h2>
          </div>
          <p className="text-xs text-slate-400">
            Issues a W3C CMS credential with policyHash + configHash and registers it on-chain.
          </p>
          <button
            onClick={handleIssueAndDelegate}
            disabled={!livenessPassed || busy === "delegate"}
            className="btn-primary w-full"
          >
            <KeyRound className="h-4 w-4" />
            {busy === "delegate" ? "Delegating..." : "Issue & Register On-Chain"}
          </button>
          {vc && (
            <div className="rounded-lg bg-ink/50 p-2 text-[11px] text-slate-300">
              VC: {shortHash(vc.credentialHash)}
            </div>
          )}
        </div>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-4 border-rose-500/30">
        <div>
          <h3 className="font-semibold text-white">Emergency Kill Switch</h3>
          <p className="text-xs text-slate-400">
            {hasActiveDel
              ? `Active delegation ${shortHash(activeDelId as string)} can be revoked immediately.`
              : "No active on-chain delegation for this wallet."}
          </p>
        </div>
        <button
          onClick={handleRevoke}
          disabled={!hasActiveDel || busy === "revoke"}
          className="btn-danger"
        >
          <ShieldOff className="h-4 w-4" />
          {busy === "revoke" ? "Revoking..." : "Revoke Delegation"}
        </button>
      </div>

      <SoulScanModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onConfirm={handleConfirmSoulScan}
        loading={busy === "scan"}
      />
    </div>
  );
}

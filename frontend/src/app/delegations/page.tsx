"use client";

import { useEffect, useState } from "react";
import {
  BadgeCheck,
  KeyRound,
  ScanFace,
  ShieldAlert,
  ShieldOff,
  UserCheck,
} from "lucide-react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { SoulScanModal } from "@/components/SoulScanModal";
import { AGENT_REGISTRY_ABI } from "@/lib/abis";
import { api, CompiledMandate, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, REVOKED_STATUS, shortHash } from "@/lib/wagmi";

export default function DelegationsPage() {
  const { address, isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [mandate, setMandate] = useState<CompiledMandate | null>(null);
  const [userDid, setUserDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [agentDid, setAgentDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [vc, setVc] = useState<{ credentialId: string; credentialHash: `0x${string}` } | null>(null);
  const [revokedNow, setRevokedNow] = useState(false);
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
      setMsg("Human liveness verified. Only boolean result stored — no face images saved.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleIssueAndDelegate() {
    if (!cfg || !userDid || !agentDid || !livenessPassed) return;
    setErr(null);
    setRevokedNow(false);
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
        detail: "Bound agent DID, policyHash, configHash, and CMS credential.",
        txHash,
      });

      await refetchDel();
      await refetchStatus();
      setMsg("CMS credential issued and delegation registered on-chain.");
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
        title: "Agent revoked immediately",
        detail: "Delegation revoked on-chain and CMS credential invalidated.",
        txHash,
      });
      setRevokedNow(true);
      await refetchDel();
      setMsg("Agent revoked immediately. All future proposals are locked out.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const hasActiveDel =
    Boolean(activeDelId) && activeDelId !== `0x${"0".repeat(64)}`;
  const statusInfo = revokedNow
    ? REVOKED_STATUS
    : (AGENT_STATUS_LABELS[Number(statusRaw ?? 0)] ?? AGENT_STATUS_LABELS[0]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Identity &amp; Delegations
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Create SoulIDs, complete consent-gated SoulScan verification, issue a
            CMS credential, or revoke the agent immediately.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${statusInfo.badgeClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
          Agent: {statusInfo.label}
        </span>
      </div>

      {revokedNow && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} />
          <div>
            <div className="font-mono text-xs font-semibold">
              LOCKOUT ACTIVE: DELEGATION_REVOKED
            </div>
            <p className="mt-0.5 text-xs">
              Both the CMS credential and on-chain delegation are revoked. Re-issue
              a new delegation to re-enable this agent.
            </p>
          </div>
        </div>
      )}

      {msg && !revokedNow && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {err}
        </div>
      )}

      <div className="panel divide-y divide-slate-200 md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-slate-700" strokeWidth={1.5} />
            <h2 className="text-sm font-semibold text-slate-900">
              1. SoulID Sign-In
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            Creates decentralized IDs for both your human wallet and the AI agent.
          </p>
          <button
            onClick={handleSoulId}
            disabled={!isConnected || busy === "did"}
            className="btn-primary w-full"
          >
            {userDid ? "SoulIDs Ready" : busy === "did" ? "Creating..." : "Create SoulIDs"}
          </button>
          {userDid && (
            <div className="space-y-1 rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 font-mono text-[11px] text-slate-600">
              <div className="truncate">User: {userDid.did}</div>
              <div className="truncate">Agent: {agentDid?.did}</div>
            </div>
          )}
        </div>

        <div className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <ScanFace className="h-5 w-5 text-slate-700" strokeWidth={1.5} />
            <h2 className="text-sm font-semibold text-slate-900">
              2. SoulScan Liveness
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            No face images are stored — boolean pass/fail result only.
          </p>
          <button
            onClick={() => setModalOpen(true)}
            disabled={!userDid}
            className="btn-secondary w-full"
          >
            {livenessPassed ? "Human Verified" : "Verify Live Human (SoulScan)"}
          </button>
          {livenessPassed && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 font-mono text-[11px] text-emerald-700">
              PASS · biometricStored: false
            </div>
          )}
        </div>

        <div className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <BadgeCheck className="h-5 w-5 text-slate-700" strokeWidth={1.5} />
            <h2 className="text-sm font-semibold text-slate-900">
              3. Issue VC &amp; Delegate
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            Issues a W3C CMS credential bound to{" "}
            <span className="font-mono text-slate-700">policyHash</span> and{" "}
            <span className="font-mono text-slate-700">configHash</span>.
          </p>
          <button
            onClick={handleIssueAndDelegate}
            disabled={!livenessPassed || busy === "delegate"}
            className="btn-primary w-full"
          >
            <KeyRound className="h-4 w-4" strokeWidth={1.5} />
            {busy === "delegate" ? "Delegating..." : "Issue & Register On-Chain"}
          </button>
          {vc && (
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2 font-mono text-[11px] text-slate-600">
              VC: {shortHash(vc.credentialHash)}
            </div>
          )}
        </div>
      </div>

      <div className="panel flex flex-wrap items-center justify-between gap-4 border-rose-200 p-5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Emergency Kill Switch
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {hasActiveDel ? (
              <>
                Active delegation{" "}
                <span className="font-mono text-slate-700">
                  {shortHash(activeDelId as string)}
                </span>{" "}
                can be revoked immediately.
              </>
            ) : (
              "No active on-chain delegation for this wallet."
            )}
          </p>
        </div>
        <button
          onClick={handleRevoke}
          disabled={!hasActiveDel || busy === "revoke"}
          className="btn-danger-solid"
        >
          <ShieldOff className="h-4 w-4" strokeWidth={1.5} />
          {busy === "revoke" ? "Revoking..." : "Revoke Agent Immediately"}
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

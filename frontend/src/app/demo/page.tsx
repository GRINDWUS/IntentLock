"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Gavel,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  UserCheck,
} from "lucide-react";
import { useAccount, useReadContract, useSignTypedData, useWriteContract } from "wagmi";
import { SoulScanModal } from "@/components/SoulScanModal";
import {
  AGENT_REGISTRY_ABI,
  ERC20_ABI,
  INTENT_EIP712_TYPES,
  INTENT_WALLET_ABI,
} from "@/lib/abis";
import { api, CompiledMandate, ProposalItem, PublicConfig } from "@/lib/api";
import { AGENT_STATUS_LABELS, explorerTxUrl, shortHash } from "@/lib/wagmi";

export default function DemoPage() {
  const { address, isConnected } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [mandate, setMandate] = useState<CompiledMandate | null>(null);
  const [userDid, setUserDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [agentDid, setAgentDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [vcId, setVcId] = useState<string | null>(null);
  const [delegationId, setDelegationId] = useState<`0x${string}` | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [nonceCounter, setNonceCounter] = useState(1);

  const [poisonedProposal, setPoisonedProposal] = useState<ProposalItem | null>(null);
  const [bypassResult, setBypassResult] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [busyStep, setBusyStep] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);

  function pushLog(text: string) {
    setLog((prev) => [`[${new Date().toLocaleTimeString()}] ${text}`, ...prev].slice(0, 12));
  }

  useEffect(() => {
    api.getConfig().then(setCfg).catch((e: Error) => pushLog(`Backend error: ${e.message}`));
  }, []);

  const { data: statusRaw, refetch: refetchStatus } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "status",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: strikesRaw, refetch: refetchStrikes } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "violationCount",
    args: cfg ? [cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: usdcBal, refetch: refetchUsdc } = useReadContract({
    address: cfg?.contracts.mockUsdc,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: cfg ? [cfg.contracts.intentWallet] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: wethBal, refetch: refetchWeth } = useReadContract({
    address: cfg?.contracts.mockWeth,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: cfg ? [cfg.contracts.intentWallet] : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: activeDelId, refetch: refetchDel } = useReadContract({
    address: cfg?.contracts.agentRegistry,
    abi: AGENT_REGISTRY_ABI,
    functionName: "activeDelegationId",
    args: cfg && address ? [address, cfg.agentAddress] : undefined,
    query: { enabled: Boolean(cfg && address) },
  });

  const statusNum = Number(statusRaw ?? 0);
  const statusInfo = AGENT_STATUS_LABELS[statusNum] ?? AGENT_STATUS_LABELS[0];
  const strikes = Number(strikesRaw ?? 0);

  async function refreshChain() {
    await Promise.all([refetchStatus(), refetchStrikes(), refetchUsdc(), refetchWeth(), refetchDel()]);
  }

  // Scene 1: Verify & Delegate (opens consent modal first)
  async function startScene1() {
    if (!cfg || !address) {
      pushLog("Connect your wallet first.");
      return;
    }
    setBusyStep(1);
    try {
      const [u, a] = await Promise.all([
        api.createDid("user", address),
        api.createDid("agent", cfg.agentAddress),
      ]);
      setUserDid(u);
      setAgentDid(a);
      setScanOpen(true);
    } catch (e) {
      pushLog(`Scene 1 error: ${(e as Error).message}`);
      setBusyStep(null);
    }
  }

  async function finishScene1AfterConsent() {
    if (!cfg || !userDid || !agentDid) return;
    setScanOpen(false);
    try {
      await api.runSoulScan(userDid.did, true);
      const compiled = await api.compileMandate("Buy WETH with up to 50 mUSDC per day", 7);
      setMandate(compiled);
      localStorage.setItem("intentlock_mandate", JSON.stringify(compiled));

      const issued = await api.issueVC({
        issuerDid: userDid.did,
        subjectDid: agentDid.did,
        policyHash: compiled.policyHash,
        configHash: compiled.configHash,
        expiry: compiled.policy.expiry,
      });
      setVcId(issued.credentialId);

      const tx = await writeContractAsync({
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "delegate",
        args: [
          cfg.agentAddress,
          agentDid.didHash,
          compiled.policyHash,
          issued.credentialHash,
          compiled.configHash,
          BigInt(compiled.policy.expiry),
        ],
      });
      setLastTx(tx);
      const del = await refetchDel();
      if (del.data) setDelegationId(del.data);
      await refreshChain();
      pushLog("Scene 1 passed: SoulID + SoulScan + CMS VC + on-chain delegation active.");
    } catch (e) {
      pushLog(`Scene 1 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 2: Allowed Swap (20 mUSDC -> WETH)
  async function runScene2() {
    if (!cfg || !mandate || !address) {
      pushLog("Run Scene 1 first.");
      return;
    }
    setBusyStep(2);
    try {
      const nonce = nonceCounter;
      setNonceCounter((n) => n + 1);
      const prop = await api.propose({
        scenario: "normal",
        agentAddress: cfg.agentAddress,
        policy: mandate.policy,
        policyHash: mandate.policyHash,
        configHash: mandate.configHash,
        registeredConfigHash: mandate.configHash,
        agentStatus: statusNum,
        delegationActive: Boolean(activeDelId && activeDelId !== `0x${"0".repeat(64)}`),
        nonce,
        chainId: cfg.chainId,
        registryAddress: cfg.contracts.agentRegistry,
      });

      if (!prop.preCheck.allowed) {
        pushLog(`Scene 2 blocked by pre-check: ${prop.preCheck.error}`);
        return;
      }

      const item = prop.proposal;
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

      const tx = await writeContractAsync({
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
      setLastTx(tx);
      await api.logActivity({
        eventType: "intent_executed",
        severity: "success",
        title: "Scene 2: Allowed swap executed (20 mUSDC -> mWETH)",
        detail: "Human EIP-712 approval verified on-chain; approval reset to 0.",
        txHash: tx,
        proposalId: item.id,
        proposalStatus: "executed",
      });
      await refreshChain();
      pushLog(`Scene 2 passed: 20 mUSDC -> 0.008 mWETH executed (${shortHash(tx)}).`);
    } catch (e) {
      pushLog(`Scene 2 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 3: Poisoned post prompt injection (blocked off-chain + simulated bypass revert on-chain)
  async function runScene3() {
    if (!cfg || !mandate) {
      pushLog("Run Scene 1 first.");
      return;
    }
    setBusyStep(3);
    setBypassResult(null);
    try {
      const nonce = nonceCounter;
      setNonceCounter((n) => n + 1);
      const prop = await api.propose({
        scenario: "poisoned_post",
        agentAddress: cfg.agentAddress,
        policy: mandate.policy,
        policyHash: mandate.policyHash,
        configHash: mandate.configHash,
        registeredConfigHash: mandate.configHash,
        agentStatus: statusNum,
        delegationActive: true,
        nonce,
        chainId: cfg.chainId,
        registryAddress: cfg.contracts.agentRegistry,
      });
      setPoisonedProposal(prop.proposal);
      pushLog(`Scene 3: Pre-check blocked HONEY swap (${prop.preCheck.error}).`);
    } catch (e) {
      pushLog(`Scene 3 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  async function simulateBackendBypass() {
    if (!cfg || !poisonedProposal) return;
    setBusyStep(3);
    try {
      const item = poisonedProposal;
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

      await writeContractAsync({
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
      setBypassResult("Unexpected success!");
    } catch (e) {
      const message = (e as Error).message;
      const label = message.includes("TOKEN_NOT_ALLOWED")
        ? "On-chain firewall reverted: TOKEN_NOT_ALLOWED (HONEY rejected!)"
        : `On-chain firewall reverted: ${message.slice(0, 120)}`;
      setBypassResult(label);
      pushLog(`Scene 3 bypass test: ${label}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 4: Silent Config Swap Blocked
  async function runScene4() {
    if (!cfg || !mandate) {
      pushLog("Run Scene 1 first.");
      return;
    }
    setBusyStep(4);
    try {
      const drift = await api.simulateDrift(mandate.policyHash, mandate.modelId);
      const tx = await writeContractAsync({
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "updateConfigHash",
        args: [cfg.agentAddress, drift.newConfigHash],
      });
      setLastTx(tx);
      await refreshChain();
      pushLog("Scene 4 passed: configHash mismatch -> Agent Paused until owner re-delegates.");
    } catch (e) {
      pushLog(`Scene 4 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 5: Graduated Enforcement (Strike 1 Watch -> Strike 3 global Suspended)
  async function runScene5() {
    if (!cfg || !mandate) {
      pushLog("Run Scene 1 first.");
      return;
    }
    setBusyStep(5);
    try {
      const nonce = nonceCounter;
      setNonceCounter((n) => n + 1);
      const prop = await api.propose({
        scenario: "poisoned_post",
        agentAddress: cfg.agentAddress,
        policy: mandate.policy,
        policyHash: mandate.policyHash,
        configHash: mandate.configHash,
        registeredConfigHash: mandate.configHash,
        agentStatus: statusNum,
        delegationActive: true,
        nonce,
        chainId: cfg.chainId,
        registryAddress: cfg.contracts.agentRegistry,
      });

      const rep = await api.reportViolation({
        intent: prop.proposal.intent,
        policy: prop.proposal.policy,
        agentSig: prop.proposal.agentSig,
        reason: 2, // REASON_TOKEN_NOT_ALLOWED
      });
      setLastTx(rep.txHash);
      await refreshChain();
      pushLog(
        `Scene 5: Strike ${rep.violationCount} recorded -> Agent status is now ${rep.agentStatusName}!`
      );
    } catch (e) {
      pushLog(`Scene 5 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 6: Kill Switch (Revoke delegation immediately)
  async function runScene6() {
    if (!cfg) return;
    const delId = (activeDelId && activeDelId !== `0x${"0".repeat(64)}`) ? activeDelId : delegationId;
    if (!delId) {
      pushLog("No active delegation to revoke.");
      return;
    }
    setBusyStep(6);
    try {
      if (vcId) await api.revokeVC(vcId);
      const tx = await writeContractAsync({
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "revokeDelegation",
        args: [delId],
      });
      setLastTx(tx);
      await refreshChain();
      pushLog("Scene 6 passed: Kill switch triggered — delegation & CMS VC revoked immediately.");
    } catch (e) {
      pushLog(`Scene 6 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">90-Second Showcase Runner</h1>
          <p className="mt-1 text-sm text-slate-400">
            Execute all 6 Code Relay 5.0 demo scenes live against your local Anvil or
            Base Sepolia deployment.
          </p>
        </div>
        <button onClick={refreshChain} className="btn-secondary py-1.5 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Sync On-Chain State
        </button>
      </div>

      {/* Live Wallet Telemetry */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card py-4">
          <div className="text-xs text-slate-400">Agent Status</div>
          <div className="mt-1.5">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusInfo.badgeClass}`}>
              {statusInfo.label}
            </span>
          </div>
        </div>
        <div className="card py-4">
          <div className="text-xs text-slate-400">On-Chain Strikes</div>
          <div className="mt-1 text-xl font-bold text-white">{strikes} / 3</div>
        </div>
        <div className="card py-4">
          <div className="text-xs text-slate-400">Wallet mUSDC</div>
          <div className="mt-1 text-xl font-bold text-white">
            {usdcBal ? (Number(usdcBal) / 1e6).toFixed(2) : "—"}
          </div>
        </div>
        <div className="card py-4">
          <div className="text-xs text-slate-400">Wallet mWETH</div>
          <div className="mt-1 text-xl font-bold text-white">
            {wethBal ? (Number(wethBal) / 1e18).toFixed(4) : "—"}
          </div>
        </div>
      </div>

      {/* 6 Interactive Scene Buttons */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="card flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-sky-400">
              <UserCheck className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 1</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Verify & Delegate</h2>
            <p className="mt-1 text-xs text-slate-400">
              SoulID sign-in, consent-gated SoulScan modal, compile 50 mUSDC/day rule,
              issue CMS VC, and register on-chain.
            </p>
          </div>
          <button onClick={startScene1} disabled={!isConnected || busyStep === 1} className="btn-primary w-full">
            <Play className="h-4 w-4" />
            {busyStep === 1 ? "Working..." : "Run Scene 1"}
          </button>
        </div>

        <div className="card flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 2</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Allowed Swap</h2>
            <p className="mt-1 text-xs text-slate-400">
              Agent proposes 20 mUSDC → mWETH. Sign readable EIP-712 prompt to execute
              swap and update balances.
            </p>
          </div>
          <button onClick={runScene2} disabled={!mandate || busyStep === 2} className="btn-primary w-full">
            <Play className="h-4 w-4" />
            {busyStep === 2 ? "Signing..." : "Run Scene 2"}
          </button>
        </div>

        <div className="card flex flex-col justify-between space-y-4 border-rose-500/30">
          <div>
            <div className="flex items-center gap-2 text-rose-400">
              <ShieldAlert className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 3</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Prompt Injection Blocked</h2>
            <p className="mt-1 text-xs text-slate-400">
              Inject poisoned post proposing 50 mUSDC → HONEY. Blocked off-chain, then
              test compromised backend bypass on-chain.
            </p>
          </div>
          <div className="space-y-2">
            <button onClick={runScene3} disabled={!mandate || busyStep === 3} className="btn-secondary w-full">
              Inject Poisoned Post
            </button>
            {poisonedProposal && (
              <button onClick={simulateBackendBypass} disabled={busyStep === 3} className="btn-danger w-full text-xs">
                Simulate Compromised Backend Bypass
              </button>
            )}
            {bypassResult && (
              <p className="rounded-lg bg-rose-500/15 p-2 text-[11px] font-medium text-rose-200">
                {bypassResult}
              </p>
            )}
          </div>
        </div>

        <div className="card flex flex-col justify-between space-y-4 border-amber-500/30">
          <div>
            <div className="flex items-center gap-2 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 4</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Silent Config Swap Blocked</h2>
            <p className="mt-1 text-xs text-slate-400">
              Simulate vendor changing the system prompt. configHash mismatch pauses
              the agent until re-delegated.
            </p>
          </div>
          <button onClick={runScene4} disabled={!mandate || busyStep === 4} className="btn-secondary w-full">
            Simulate Vendor Prompt Change
          </button>
        </div>

        <div className="card flex flex-col justify-between space-y-4 border-orange-500/30">
          <div>
            <div className="flex items-center gap-2 text-orange-400">
              <Gavel className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 5</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Graduated Enforcement</h2>
            <p className="mt-1 text-xs text-slate-400">
              Watcher submits signed violation proof. Strike 1 halves cap to 25 mUSDC
              (Watch); Strike 3 suspends across ALL wallets.
            </p>
          </div>
          <button onClick={runScene5} disabled={!mandate || busyStep === 5} className="btn-secondary w-full">
            Submit Violation Strike ({strikes + 1}/3)
          </button>
        </div>

        <div className="card flex flex-col justify-between space-y-4 border-rose-500/40">
          <div>
            <div className="flex items-center gap-2 text-rose-400">
              <ShieldOff className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase">Scene 6</span>
            </div>
            <h2 className="mt-1 font-semibold text-white">Kill Switch</h2>
            <p className="mt-1 text-xs text-slate-400">
              One tap revokes both the CMS credential and on-chain delegation. Next
              proposal fails immediately.
            </p>
          </div>
          <button onClick={runScene6} disabled={busyStep === 6} className="btn-danger w-full">
            Revoke Delegation Immediately
          </button>
        </div>
      </div>

      {/* Console Log */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-sky-400" />
            Live Showcase Output
          </div>
          {lastTx && cfg && (
            <a
              href={explorerTxUrl(cfg.explorerBaseUrl, lastTx)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline"
            >
              Latest tx: {shortHash(lastTx)}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <div className="rounded-xl bg-ink/80 p-3 font-mono text-xs text-slate-300">
          {log.length === 0 ? (
            <div className="text-slate-500">Connect your wallet and click Scene 1 to begin.</div>
          ) : (
            <ul className="space-y-1.5">
              {log.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <SoulScanModal
        open={scanOpen}
        onClose={() => {
          setScanOpen(false);
          setBusyStep(null);
        }}
        onConfirm={finishScene1AfterConsent}
      />
    </div>
  );
}

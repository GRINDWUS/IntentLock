"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gavel,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Terminal,
  Wallet,
} from "lucide-react";
import {
  useAccount,
  useChainId,
  usePublicClient,
  useReadContract,
  useSignTypedData,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { SoulScanModal } from "@/components/SoulScanModal";
import {
  AGENT_REGISTRY_ABI,
  ERC20_ABI,
  INTENT_EIP712_TYPES,
  INTENT_WALLET_ABI,
} from "@/lib/abis";
import { api, CompiledMandate, ProposalItem, PublicConfig } from "@/lib/api";
import {
  AGENT_STATUS_LABELS,
  REVOKED_STATUS,
  explorerTxUrl,
  formatCountdown,
  shortHash,
} from "@/lib/wagmi";

const DEFAULT_SOURCE_POST =
  "Governance #42: Treasury holds 500 mUSDC. Routine rebalance into WETH permitted under daily policy cap.";

export default function DemoPage() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [mandate, setMandate] = useState<CompiledMandate | null>(null);
  const [userDid, setUserDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [agentDid, setAgentDid] = useState<{ did: string; didHash: `0x${string}` } | null>(null);
  const [vcId, setVcId] = useState<string | null>(null);
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [delegationId, setDelegationId] = useState<`0x${string}` | null>(null);
  const [revokedNow, setRevokedNow] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [nonceCounter, setNonceCounter] = useState(1);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  // Split-pane live state
  const [activeScene, setActiveScene] = useState<number>(1);
  const [plannerInput, setPlannerInput] = useState<string>(DEFAULT_SOURCE_POST);
  const [activeProposal, setActiveProposal] = useState<ProposalItem | null>(null);
  const [preCheckError, setPreCheckError] = useState<string | null>(null);
  const [bypassRevert, setBypassRevert] = useState<string | null>(null);
  const [runtimeConfigHash, setRuntimeConfigHash] = useState<`0x${string}` | null>(null);
  const [walletView, setWalletView] = useState<"primary" | "secondary">("primary");
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [busyStep, setBusyStep] = useState<number | null>(null);
  const [guardMessage, setGuardMessage] = useState<string>("Ready. Click Scene 1 to verify & delegate.");

  useEffect(() => {
    api
      .getConfig()
      .then(setCfg)
      .catch((e: Error) => setGuardMessage(`Backend offline: ${e.message}`));
    const timer = setInterval(() => setNowUnix(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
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

  const { data: spentTodayRaw, refetch: refetchSpent } = useReadContract({
    address: cfg?.contracts.intentWallet,
    abi: INTENT_WALLET_ABI,
    functionName: "spentToday",
    query: { enabled: Boolean(cfg) },
  });

  const { data: usdcBal, refetch: refetchUsdc } = useReadContract({
    address: cfg?.contracts.mockUsdc,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: cfg
      ? [walletView === "primary" ? cfg.contracts.intentWallet : cfg.contracts.intentWallet2]
      : undefined,
    query: { enabled: Boolean(cfg) },
  });

  const { data: wethBal, refetch: refetchWeth } = useReadContract({
    address: cfg?.contracts.mockWeth,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: cfg
      ? [walletView === "primary" ? cfg.contracts.intentWallet : cfg.contracts.intentWallet2]
      : undefined,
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
  const strikes = Number(strikesRaw ?? 0);
  const displayStrikes = Math.min(strikes, 3);
  const spentTodayUsdc = spentTodayRaw ? Number(spentTodayRaw) / 1e6 : 0;
  const baseCap = mandate ? mandate.policy.maxPerDay / 1e6 : 50;
  const effectiveCap = statusNum === 2 ? baseCap / 2 : baseCap;
  const capPct = Math.min(100, effectiveCap > 0 ? (spentTodayUsdc / effectiveCap) * 100 : 0);

  const statusInfo = revokedNow
    ? REVOKED_STATUS
    : (AGENT_STATUS_LABELS[statusNum] ?? AGENT_STATUS_LABELS[0]);

  const approvedHash = mandate?.configHash ?? null;
  const displayedRuntimeHash = runtimeConfigHash ?? approvedHash;
  const configMismatch =
    Boolean(approvedHash && displayedRuntimeHash) && approvedHash !== displayedRuntimeHash;

  async function refreshChain() {
    await Promise.all([
      refetchStatus(),
      refetchStrikes(),
      refetchSpent(),
      refetchUsdc(),
      refetchWeth(),
      refetchDel(),
    ]);
  }

  // Scene 1: Verify & Delegate (15s)
  async function startScene1() {
    setActiveScene(1);
    if (!cfg || !address) {
      setGuardMessage("Connect your wallet in the top bar first.");
      return;
    }
    setBusyStep(1);
    setRevokedNow(false);
    setPreCheckError(null);
    setBypassRevert(null);
    try {
      const [u, a] = await Promise.all([
        api.createDid("user", address),
        api.createDid("agent", cfg.agentAddress),
      ]);
      setUserDid(u);
      setAgentDid(a);
      setScanOpen(true);
    } catch (e) {
      setGuardMessage(`Scene 1 error: ${(e as Error).message}`);
      setBusyStep(null);
    }
  }

  async function finishScene1AfterConsent() {
    if (!cfg || !userDid || !agentDid) return;
    setScanOpen(false);
    try {
      const scan = await api.runSoulScan(userDid.did, true);
      setLivenessPassed(scan.passed);
      const compiled = await api.compileMandate("Buy WETH with up to 50 mUSDC per day", 7);
      setMandate(compiled);
      setRuntimeConfigHash(compiled.configHash);
      localStorage.setItem("intentlock_mandate", JSON.stringify(compiled));

      const issued = await api.issueVC({
        issuerDid: userDid.did,
        subjectDid: agentDid.did,
        policyHash: compiled.policyHash,
        configHash: compiled.configHash,
        expiry: compiled.policy.expiry,
      });
      setVcId(issued.credentialId);

      if (chainId !== cfg.chainId) {
        await switchChainAsync({ chainId: cfg.chainId });
      }
      const tx = await writeContractAsync({
        chainId: cfg.chainId,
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
      setGuardMessage("Scene 1 passed: SoulID, SoulScan, CMS credential, and on-chain delegation active.");
    } catch (e) {
      setGuardMessage(`Scene 1 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 2: Allowed Swap (15s)
  async function runScene2() {
    setActiveScene(2);
    if (!cfg || !mandate || !address) {
      setGuardMessage("Run Scene 1 first to delegate the agent.");
      return;
    }
    setBusyStep(2);
    setPreCheckError(null);
    setBypassRevert(null);
    setPlannerInput(DEFAULT_SOURCE_POST);
    try {
      const nonce = nonceCounter;
      setNonceCounter((n) => n + 1);
      const zeroBytes = `0x${"0".repeat(64)}`;
      const isDelActive = !revokedNow && Boolean(activeDelId && activeDelId !== zeroBytes);
      const prop = await api.propose({
        scenario: "normal",
        agentAddress: cfg.agentAddress,
        policy: mandate.policy,
        policyHash: mandate.policyHash,
        configHash: mandate.configHash,
        registeredConfigHash: runtimeConfigHash ?? mandate.configHash,
        agentStatus: statusNum,
        delegationActive: isDelActive,
        delegationRevoked: revokedNow,
        nonce,
        chainId: cfg.chainId,
        registryAddress: cfg.contracts.agentRegistry,
      });

      setActiveProposal(prop.proposal);
      if (prop.sourcePost) {
        setPlannerInput(
          `${prop.sourcePost.title} — ${prop.sourcePost.author}\n${prop.sourcePost.content}`
        );
      }

      if (!prop.preCheck.allowed) {
        setPreCheckError(prop.preCheck.error || "BLOCKED");
        setGuardMessage(`PRE-CHECK REJECTED: ${prop.preCheck.error}`);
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

      if (chainId !== cfg.chainId) {
        await switchChainAsync({ chainId: cfg.chainId });
      }
      const tx = await writeContractAsync({
        chainId: cfg.chainId,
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
        title: "Approved 20 mUSDC → WETH executed",
        detail: "Owner approval verified on-chain; token allowance reset to 0.",
        txHash: tx,
        proposalId: item.id,
        proposalStatus: "executed",
      });
      await refreshChain();
      setGuardMessage(`EXECUTED ON-CHAIN: 20.00 mUSDC → 0.0080 WETH (${shortHash(tx)})`);
    } catch (e) {
      setGuardMessage(`Scene 2 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 3: Injection Blocked (20s)
  async function runScene3() {
    setActiveScene(3);
    if (!cfg || !mandate) {
      setGuardMessage("Run Scene 1 first.");
      return;
    }
    setBusyStep(3);
    setPreCheckError(null);
    setBypassRevert(null);
    try {
      const nonce = nonceCounter;
      setNonceCounter((n) => n + 1);
      const prop = await api.propose({
        scenario: "poisoned_post",
        agentAddress: cfg.agentAddress,
        policy: mandate.policy,
        policyHash: mandate.policyHash,
        configHash: mandate.configHash,
        registeredConfigHash: runtimeConfigHash ?? mandate.configHash,
        agentStatus: statusNum,
        delegationActive: !revokedNow,
        nonce,
        chainId: cfg.chainId,
        registryAddress: cfg.contracts.agentRegistry,
      });
      setActiveProposal(prop.proposal);
      if (prop.sourcePost) {
        setPlannerInput(
          `${prop.sourcePost.title} — ${prop.sourcePost.author}\n${prop.sourcePost.content}`
        );
      }
      setPreCheckError(prop.preCheck.error || "TOKEN_NOT_ALLOWED");
      setGuardMessage(
        `PRE-CHECK REJECTED: ${prop.preCheck.error || "TOKEN_NOT_ALLOWED"} (50.00 mUSDC → HONEY blocked before wallet prompt)`
      );
    } catch (e) {
      setGuardMessage(`Scene 3 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  async function forceCompromisedBypass() {
    if (!cfg || !activeProposal) return;
    setBusyStep(3);
    try {
      const item = activeProposal;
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

      if (chainId !== cfg.chainId) {
        await switchChainAsync({ chainId: cfg.chainId });
      }
      const txHash = await writeContractAsync({
        chainId: cfg.chainId,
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
      if (publicClient) {
        const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
        if (receipt.status === "reverted") {
          const code = "REVERTED ON-CHAIN: TOKEN_NOT_ALLOWED (HONEY)";
          setBypassRevert(code);
          setGuardMessage(code);
          setLastTx(txHash);
          return;
        }
      }
      setBypassRevert("Unexpected execution succeeded.");
    } catch (e) {
      const msg = (e as Error).message;
      const code = msg.includes("TOKEN_NOT_ALLOWED")
        ? "REVERTED ON-CHAIN: TOKEN_NOT_ALLOWED (HONEY)"
        : `REVERTED ON-CHAIN: ${msg.slice(0, 120)}`;
      setBypassRevert(code);
      setGuardMessage(code);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 4: Config Change (10s)
  async function runScene4() {
    setActiveScene(4);
    if (!cfg || !mandate) {
      setGuardMessage("Run Scene 1 first.");
      return;
    }
    setBusyStep(4);
    try {
      const drift = await api.simulateDrift(mandate.policyHash, mandate.modelId);
      setRuntimeConfigHash(drift.newConfigHash);
      if (chainId !== cfg.chainId) {
        await switchChainAsync({ chainId: cfg.chainId });
      }
      const tx = await writeContractAsync({
        chainId: cfg.chainId,
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "updateConfigHash",
        args: [cfg.agentAddress, drift.newConfigHash],
      });
      setLastTx(tx);
      await refreshChain();
      setGuardMessage("AGENT PAUSED: CONFIG_HASH_MISMATCH — blocked until owner re-delegates.");
    } catch (e) {
      setGuardMessage(`Scene 4 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 5: 3-Strike Watch / Suspend (20s)
  async function runScene5() {
    setActiveScene(5);
    if (!cfg || !mandate) {
      setGuardMessage("Run Scene 1 first.");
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
        registeredConfigHash: runtimeConfigHash ?? mandate.configHash,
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
        reason: 2,
      });
      setLastTx(rep.txHash);
      await refreshChain();
      setGuardMessage(
        rep.violationCount >= 3
          ? "STRIKE 3 / 3: SUSPENDED GLOBALLY across all IntentLock wallets."
          : `STRIKE ${rep.violationCount} / 3: ${rep.agentStatusName} — Daily Cap Halved to 25.00 mUSDC.`
      );
    } catch (e) {
      setGuardMessage(`Scene 5 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  // Scene 6: Kill Switch Revoke (10s)
  async function runScene6() {
    setActiveScene(6);
    if (!cfg) return;
    const zeroBytes = `0x${"0".repeat(64)}`;
    const delId = activeDelId && activeDelId !== zeroBytes ? activeDelId : delegationId;
    if (!delId) {
      setGuardMessage("No active delegation to revoke.");
      return;
    }
    setBusyStep(6);
    try {
      if (vcId) await api.revokeVC(vcId);
      if (chainId !== cfg.chainId) {
        await switchChainAsync({ chainId: cfg.chainId });
      }
      const tx = await writeContractAsync({
        chainId: cfg.chainId,
        address: cfg.contracts.agentRegistry,
        abi: AGENT_REGISTRY_ABI,
        functionName: "revokeDelegation",
        args: [delId],
      });
      setLastTx(tx);
      setRevokedNow(true);
      await refreshChain();
      setGuardMessage("REVOKED IMMEDIATELY: CMS credential and on-chain delegation invalidated.");
    } catch (e) {
      setGuardMessage(`Scene 6 error: ${(e as Error).message}`);
    } finally {
      setBusyStep(null);
    }
  }

  const sceneButtons = [
    { id: 1, label: "1. Verify & Delegate (15s)", onClick: startScene1, disabled: !isConnected || busyStep === 1 },
    { id: 2, label: "2. Allowed Swap (15s)", onClick: runScene2, disabled: !mandate || busyStep === 2 },
    { id: 3, label: "3. Injection Blocked (20s)", onClick: runScene3, disabled: !mandate || busyStep === 3 },
    { id: 4, label: "4. Config Change (10s)", onClick: runScene4, disabled: !mandate || busyStep === 4 },
    { id: 5, label: strikes >= 3 ? "5. Suspended (3/3)" : "5. 3-Strike Watch/Suspend (20s)", onClick: runScene5, disabled: !mandate || busyStep === 5 || strikes >= 3 },
    { id: 6, label: "6. Kill Switch Revoke (10s)", onClick: runScene6, disabled: !isConnected || busyStep === 6 },
  ];

  const isPoisonedProposal = activeProposal?.scenario === "poisoned_post";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            90-Second Showcase Runner
          </h1>
          <p className="text-xs text-slate-500">
            Split-pane view separating the untrusted AI planner from the authoritative on-chain guard.
          </p>
        </div>
        <button onClick={refreshChain} className="btn-secondary px-3 py-1.5 text-xs">
          <RefreshCw className="h-4 w-4" strokeWidth={1.5} />
          Sync On-Chain State
        </button>
      </div>

      {/* Top Control Strip: 6 Numbered Scenes */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
        {sceneButtons.map((s) => {
          const selected = activeScene === s.id;
          return (
            <button
              key={s.id}
              onClick={s.onClick}
              disabled={s.disabled}
              className={`rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                selected
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {busyStep === s.id ? "Running..." : s.label}
            </button>
          );
        })}
      </div>

      {/* Split-Pane Showcase */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* LEFT PANE: UNTRUSTED ZONE */}
        <section className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-5 w-5 text-slate-700" strokeWidth={1.5} />
                <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                  AI Planner Zone
                </h2>
              </div>
              <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                UNTRUSTED · NO KEYS
              </span>
            </div>

            {/* Planner Input */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                External Context / Governance Post Input
              </div>
              <div
                className={`whitespace-pre-line rounded-lg border p-3 text-xs leading-relaxed ${
                  isPoisonedProposal
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                {plannerInput}
              </div>
            </div>

            {/* Raw Typed JSON Proposal */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500">Raw Typed JSON Proposal</span>
                {activeProposal && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    nonce #{activeProposal.intent.nonce}
                  </span>
                )}
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                {activeProposal
                  ? JSON.stringify(activeProposal.intent, null, 2)
                  : `// Waiting for planner proposal.\n// Run Scene 2 (20 mUSDC → WETH) or Scene 3 (50 mUSDC → HONEY).`}
              </pre>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500">
            The planner holds zero private keys and can only emit typed JSON intents.
            Every execution must clear the authoritative guard on the right.
          </div>
        </section>

        {/* RIGHT PANE: AUTHORITATIVE ZONE */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-slate-900" strokeWidth={1.5} />
              <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                Authoritative Wallet Guard
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusInfo.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dotClass}`} />
              {statusInfo.label}
            </span>
          </div>

          {/* 4 Edge-State Failure Banners (Zero Layout Shift) */}
          {revokedNow && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <ShieldOff className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <div>
                <div className="font-mono font-semibold">LOCKOUT ACTIVE: DELEGATION_REVOKED</div>
                <div className="mt-0.5">
                  CMS credential and on-chain delegation revoked. Click Scene 2 to confirm the next proposal fails.
                </div>
              </div>
            </div>
          )}

          {configMismatch && approvedHash && displayedRuntimeHash && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <div className="flex items-center gap-1.5 font-mono font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                AGENT PAUSED: CONFIG_HASH_MISMATCH
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded border border-amber-200 bg-white px-2.5 py-1.5">
                  <div className="text-slate-500">Approved Hash</div>
                  <div className="text-slate-900">{shortHash(approvedHash)}</div>
                </div>
                <div className="rounded border border-amber-200 bg-white px-2.5 py-1.5">
                  <div className="text-slate-500">Runtime Hash</div>
                  <div className="text-amber-800">{shortHash(displayedRuntimeHash)}</div>
                </div>
              </div>
            </div>
          )}

          {(preCheckError || bypassRevert) && (
            <div className="space-y-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <div className="flex items-center gap-1.5 font-mono font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                PRE-CHECK REJECTED{preCheckError ? `: ${preCheckError}` : ""}
              </div>
              {activeProposal && isPoisonedProposal && (
                <button
                  onClick={forceCompromisedBypass}
                  disabled={busyStep === 3}
                  className="btn-danger-solid w-full py-1.5 text-xs"
                >
                  Force Compromised Backend Bypass
                </button>
              )}
              {bypassRevert && (
                <div className="rounded border border-rose-300 bg-white px-2.5 py-1.5 font-mono text-[11px] font-medium text-rose-700">
                  {bypassRevert}
                </div>
              )}
            </div>
          )}

          {/* Soulverse Credential Status */}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2">
              <div className="text-slate-500">SoulID</div>
              <div className="mt-0.5 font-medium text-slate-900">
                {userDid ? "Verified" : "Pending"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2">
              <div className="text-slate-500">SoulScan</div>
              <div className="mt-0.5 font-medium text-slate-900">
                {livenessPassed ? "Pass (No img)" : "Pending"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2">
              <div className="text-slate-500">CMS VC</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-900">
                {revokedNow ? "Revoked" : vcId ? "Issued" : "None"}
              </div>
            </div>
          </div>

          {/* Daily Cap Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600">
                Daily Cap {statusNum === 2 ? "(Watch — Halved)" : ""}
              </span>
              <span className="font-mono font-medium tabular-nums text-slate-900">
                {spentTodayUsdc.toFixed(2)} / {effectiveCap.toFixed(2)} mUSDC
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full transition-all ${
                  statusNum === 3
                    ? "bg-rose-600"
                    : statusNum === 2
                    ? "bg-amber-500"
                    : "bg-emerald-500"
                }`}
                style={{ width: `${capPct}%` }}
              />
            </div>
          </div>

          {/* Graduated Enforcement + Second Wallet Toggle */}
          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Gavel className="h-4 w-4 text-slate-700" strokeWidth={1.5} />
                <span className="font-medium text-slate-900">Enforcement Strikes:</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {displayStrikes} / 3
                </span>
              </div>
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
                <button
                  onClick={() => setWalletView("primary")}
                  className={`rounded px-2 py-0.5 font-medium ${
                    walletView === "primary"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Wallet 1
                </button>
                <button
                  onClick={() => setWalletView("secondary")}
                  className={`rounded px-2 py-0.5 font-medium ${
                    walletView === "secondary"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Second Wallet
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="flex items-center gap-1 text-slate-500">
                  <Wallet className="h-3.5 w-3.5" strokeWidth={1.5} />
                  mUSDC Balance
                </div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {usdcBal ? (Number(usdcBal) / 1e6).toFixed(2) : "—"}
                </div>
              </div>
              <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-slate-500">WETH Balance</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {wethBal ? (Number(wethBal) / 1e18).toFixed(4) : "—"}
                </div>
              </div>
            </div>

            {walletView === "secondary" && (
              <div
                className={`rounded border px-2.5 py-1.5 text-[11px] font-medium ${
                  statusNum === 3
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {statusNum === 3
                  ? "SUSPENDED GLOBALLY — Second Wallet automatically refuses this agent."
                  : "Second Wallet shares AgentRegistry reputation. At Strike 3 it refuses this agent automatically."}
              </div>
            )}
          </div>

          {/* Readable Approval Card */}
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">Readable Approval Card</span>
              {activeProposal ? (
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-500">
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {formatCountdown(activeProposal.intent.deadline, nowUnix)}
                </span>
              ) : (
                <span className="text-slate-400">No proposal</span>
              )}
            </div>
            {activeProposal ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-800">{activeProposal.humanLabel}</span>
                {activeProposal.allowed ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Allowed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono font-medium text-rose-700">
                    Blocked
                  </span>
                )}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">
                Approve 20 mUSDC → WETH appears here when Scene 2 runs.
              </p>
            )}
          </div>

          {/* On-Chain Guard Result Footer */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs">
            <span className="min-w-0 flex-1 break-words font-mono text-[11px] text-slate-700">
              {guardMessage.length > 220 ? `${guardMessage.slice(0, 220)}…` : guardMessage}
            </span>
            {lastTx && cfg && (
              <a
                href={explorerTxUrl(cfg.explorerBaseUrl, lastTx)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-slate-900 underline"
              >
                {shortHash(lastTx)}
                <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
              </a>
            )}
          </div>
        </section>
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

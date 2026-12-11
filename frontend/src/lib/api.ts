export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export interface PublicConfig {
  chainId: number;
  rpcUrl: string;
  explorerBaseUrl: string;
  contracts: {
    mockUsdc: `0x${string}`;
    mockWeth: `0x${string}`;
    honey: `0x${string}`;
    mockDex: `0x${string}`;
    agentRegistry: `0x${string}`;
    intentWallet: `0x${string}`;
    intentWallet2: `0x${string}`;
  };
  agentAddress: `0x${string}`;
  watcherAddress: `0x${string}`;
  plannerMode: string;
  soulverseMode: string;
  modelId: string;
}

export interface PolicyJson {
  allowedTokensIn: `0x${string}`[];
  allowedTokensOut: `0x${string}`[];
  allowedTarget: `0x${string}`;
  maxPerTx: number;
  maxPerDay: number;
  expiry: number;
}

export interface CompiledMandate {
  mandateText: string;
  summary: string;
  policy: PolicyJson;
  policyHash: `0x${string}`;
  configHash: `0x${string}`;
  modelId: string;
  systemPromptHash: `0x${string}`;
  toolManifestHash: `0x${string}`;
  unitLabel: string;
  decimals: number;
}

export interface IntentJson {
  agent: `0x${string}`;
  policyHash: `0x${string}`;
  configHash: `0x${string}`;
  action: number;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: number;
  minAmountOut: number;
  nonce: number;
  deadline: number;
}

export interface ProposalItem {
  id: number;
  createdAt: number;
  scenario: string;
  humanLabel: string;
  rationale: string;
  intent: IntentJson;
  policy: PolicyJson;
  agentSig: `0x${string}`;
  allowed: boolean;
  errorCode: string | null;
  reportableReason: number | null;
  status: string;
  txHash: string | null;
}

export interface ActivityItem {
  id: number;
  createdAt: number;
  eventType: string;
  severity: "info" | "success" | "warning" | "danger";
  title: string;
  detail: string;
  txHash: string | null;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(body.detail || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getConfig: () => apiFetch<PublicConfig>("/config"),
  compileMandate: (text: string, expiryDays = 7) =>
    apiFetch<CompiledMandate>("/mandate/compile", {
      method: "POST",
      body: JSON.stringify({ text, expiryDays }),
    }),
  createDid: (role: "user" | "agent", address: string) =>
    apiFetch<{ did: string; didHash: `0x${string}`; provider: string }>(
      "/soulverse/did",
      {
        method: "POST",
        body: JSON.stringify({ role, address }),
      }
    ),
  runSoulScan: (userDid: string, consentGiven: boolean) =>
    apiFetch<{ passed: boolean; checkedAt: number; biometricStored: boolean }>(
      "/soulverse/soulscan",
      {
        method: "POST",
        body: JSON.stringify({ userDid, consentGiven }),
      }
    ),
  issueVC: (payload: {
    issuerDid: string;
    subjectDid: string;
    policyHash: string;
    configHash: string;
    expiry: number;
  }) =>
    apiFetch<{ credentialId: string; credentialHash: `0x${string}`; credential: Record<string, unknown> }>(
      "/soulverse/vc/issue",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  verifyVC: (credentialId: string) =>
    apiFetch<{ valid: boolean; reason?: string }>(
      `/soulverse/vc/${encodeURIComponent(credentialId)}/verify`
    ),
  revokeVC: (credentialId: string) =>
    apiFetch<{ revoked: boolean }>("/soulverse/vc/revoke", {
      method: "POST",
      body: JSON.stringify({ credentialId }),
    }),
  simulateDrift: (policyHash: string, modelId = "llama-3.1-8b-instant") =>
    apiFetch<{ newConfigHash: `0x${string}` }>("/config/simulate-drift", {
      method: "POST",
      body: JSON.stringify({ policyHash, modelId }),
    }),
  propose: (payload: Record<string, unknown>) =>
    apiFetch<{
      proposal: ProposalItem;
      sourcePost: { title: string; author: string; content: string };
      plannerMode: string;
      preCheck: {
        allowed: boolean;
        error: string | null;
        reportableReasonCode: number | null;
        effectiveMaxPerTx: number;
        effectiveMaxPerDay: number;
        explanation: string;
      };
    }>("/planner/propose", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reportViolation: (payload: {
    intent: IntentJson;
    policy: PolicyJson;
    agentSig: `0x${string}`;
    reason: number;
  }) =>
    apiFetch<{
      txHash: string;
      blockNumber: number;
      violationCount: number;
      agentStatus: number;
      agentStatusName: string;
    }>("/watcher/report-violation", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getProposals: () => apiFetch<ProposalItem[]>("/proposals"),
  getActivity: () => apiFetch<ActivityItem[]>("/activity"),
  logActivity: (payload: {
    eventType: string;
    severity: "info" | "success" | "warning" | "danger";
    title: string;
    detail: string;
    txHash?: string;
    proposalId?: number;
    proposalStatus?: string;
  }) =>
    apiFetch<ActivityItem>("/activity", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

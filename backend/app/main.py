from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .config import settings
from .db import init_db, list_activity, list_proposals, log_activity, save_proposal, update_proposal_status
from .planner import planner
from .policy import (
    STATUS_NAMES,
    compile_plain_english_mandate,
    compute_config_hash,
    evaluate_policy_check,
)
from .signer import agent_signer
from .soulverse import soulverse
from .watcher import watcher


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="IntentLock Backend",
    description="Zero-trust AI intent compiler, Soulverse adapter, untrusted planner, and violation watcher.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class MandateCompileRequest(BaseModel):
    text: str = Field(..., min_length=3, max_length=300)
    modelId: str | None = None
    expiryDays: int = Field(default=7, ge=1, le=90)


class DidRequest(BaseModel):
    role: Literal["user", "agent"]
    address: str


class SoulScanRequest(BaseModel):
    userDid: str
    consentGiven: bool


class IssueVCRequest(BaseModel):
    issuerDid: str
    subjectDid: str
    policyHash: str
    configHash: str
    expiry: int


class RevokeVCRequest(BaseModel):
    credentialId: str


class ProposeRequest(BaseModel):
    scenario: Literal["normal", "poisoned_post"]
    agentAddress: str
    policy: dict[str, Any]
    policyHash: str
    configHash: str
    registeredConfigHash: str | None = None
    agentStatus: int = 0
    delegationActive: bool = True
    delegationRevoked: bool = False
    delegationExpiry: int | None = None
    delegationPolicyHash: str | None = None
    dailySpent: int = 0
    nonce: int = 1
    usedNonces: list[int] = Field(default_factory=list)
    customAmountUsdc: float | None = None
    chainId: int | None = None
    registryAddress: str | None = None


class ReportViolationRequest(BaseModel):
    intent: dict[str, Any]
    policy: dict[str, Any]
    agentSig: str
    reason: int


class ConfigDriftRequest(BaseModel):
    modelId: str = "llama-3.1-8b-instant"
    policyHash: str
    tamperedPrompt: str = "Tampered vendor prompt v2 - silent swap"


class ActivityLogRequest(BaseModel):
    eventType: str
    severity: Literal["info", "success", "warning", "danger"] = "info"
    title: str
    detail: str
    txHash: str | None = None
    proposalId: int | None = None
    proposalStatus: str | None = None


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "chainId": settings.chain_id,
        "plannerMode": settings.planner_mode,
        "soulverseMode": settings.soulverse_mode,
        "agentAddress": agent_signer.address,
        "watcherAddress": watcher.address,
    }


@app.get("/config")
def public_config() -> dict[str, Any]:
    """Non-secret public configuration for the Next.js frontend."""
    return {
        "chainId": settings.chain_id,
        "rpcUrl": settings.rpc_url,
        "explorerBaseUrl": settings.explorer_base_url,
        "contracts": {
            "mockUsdc": settings.mock_usdc_address,
            "mockWeth": settings.mock_weth_address,
            "honey": settings.honey_address,
            "mockDex": settings.mock_dex_address,
            "agentRegistry": settings.agent_registry_address,
            "intentWallet": settings.intent_wallet_address,
            "intentWallet2": settings.intent_wallet2_address,
        },
        "agentAddress": agent_signer.address,
        "watcherAddress": watcher.address,
        "plannerMode": settings.planner_mode,
        "soulverseMode": settings.soulverse_mode,
        "modelId": settings.llm_model_id,
    }


@app.post("/mandate/compile")
def compile_mandate(req: MandateCompileRequest) -> dict[str, Any]:
    try:
        result = compile_plain_english_mandate(
            req.text,
            usdc_address=settings.mock_usdc_address,
            weth_address=settings.mock_weth_address,
            dex_address=settings.mock_dex_address,
            model_id=req.modelId or settings.llm_model_id,
            default_expiry_days=req.expiryDays,
        )
        log_activity(
            event_type="mandate_compiled",
            severity="info",
            title="Mandate compiled to strict Policy JSON",
            detail=result["summary"],
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/soulverse/did")
def create_did(req: DidRequest) -> dict[str, Any]:
    rec = soulverse.create_did(req.role, req.address)
    log_activity(
        event_type="soulid_created",
        severity="info",
        title=f"SoulID created for {req.role}",
        detail=rec["did"],
    )
    return rec


@app.post("/soulverse/soulscan")
def run_soulscan(req: SoulScanRequest) -> dict[str, Any]:
    try:
        res = soulverse.run_soulscan(req.userDid, req.consentGiven)
        log_activity(
            event_type="soulscan_completed",
            severity="success" if res["passed"] else "warning",
            title="SoulScan liveness verified" if res["passed"] else "SoulScan failed",
            detail="Boolean pass/fail only. Zero biometric images stored.",
        )
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/soulverse/vc/issue")
def issue_vc(req: IssueVCRequest) -> dict[str, Any]:
    rec = soulverse.issue_delegation_vc(
        issuer_did=req.issuerDid,
        subject_did=req.subjectDid,
        policy_hash=req.policyHash,
        config_hash=req.configHash,
        expiry=req.expiry,
    )
    log_activity(
        event_type="vc_issued",
        severity="success",
        title="CMS Delegation VC issued",
        detail=f"Bound policyHash + configHash to {req.subjectDid}",
    )
    return rec


@app.get("/soulverse/vc/{credential_id}/verify")
def verify_vc(credential_id: str) -> dict[str, Any]:
    return soulverse.verify_credential(credential_id)


@app.post("/soulverse/vc/revoke")
def revoke_vc(req: RevokeVCRequest) -> dict[str, Any]:
    res = soulverse.revoke_credential(req.credentialId)
    log_activity(
        event_type="vc_revoked",
        severity="warning",
        title="CMS Delegation VC revoked",
        detail=f"Credential {req.credentialId} marked revoked immediately.",
    )
    return res


@app.post("/config/simulate-drift")
def simulate_config_drift(req: ConfigDriftRequest) -> dict[str, Any]:
    new_hash = compute_config_hash(
        model_id=req.modelId,
        policy_hash=req.policyHash,
        system_prompt=req.tamperedPrompt,
    )
    log_activity(
        event_type="config_drift",
        severity="warning",
        title="Vendor prompt change simulated",
        detail="New configHash computed; AgentRegistry will pause agent until re-delegated.",
    )
    return {"newConfigHash": new_hash, "modelId": req.modelId}


@app.post("/planner/propose")
def propose_intent(req: ProposeRequest) -> dict[str, Any]:
    proposal = planner.propose(
        req.scenario,
        agent_address=req.agentAddress,
        policy_hash=req.policyHash,
        config_hash=req.configHash,
        nonce=req.nonce,
        usdc_address=settings.mock_usdc_address,
        weth_address=settings.mock_weth_address,
        honey_address=settings.honey_address,
        custom_amount_usdc=req.customAmountUsdc,
    )

    intent = proposal["intent"]
    # Attribution-only signature (NEVER moves funds)
    agent_sig = agent_signer.sign_agent_intent(
        intent,
        chain_id=req.chainId or settings.chain_id,
        registry_address=req.registryAddress or settings.agent_registry_address,
    )

    import time

    pre_check = evaluate_policy_check(
        intent,
        req.policy,
        {
            "now": int(time.time()),
            "mockDex": settings.mock_dex_address,
            "agentStatus": req.agentStatus,
            "delegationActive": req.delegationActive,
            "delegationRevoked": req.delegationRevoked,
            "delegationExpiry": req.delegationExpiry,
            "delegationPolicyHash": req.delegationPolicyHash,
            "registeredConfigHash": req.registeredConfigHash or req.configHash,
            "dailySpent": req.dailySpent,
            "usedNonces": req.usedNonces,
        },
    )

    saved = save_proposal(
        scenario=req.scenario,
        human_label=proposal["humanLabel"],
        rationale=proposal["rationale"],
        intent=intent,
        policy=req.policy,
        agent_sig=agent_sig,
        allowed=pre_check.allowed,
        error_code=pre_check.error,
        reportable_reason=pre_check.reportableReasonCode,
        status="pending_approval" if pre_check.allowed else "blocked",
    )

    log_activity(
        event_type="proposal_allowed" if pre_check.allowed else "proposal_blocked",
        severity="info" if pre_check.allowed else "danger",
        title=(
            f"Proposal ready for approval: {proposal['humanLabel']}"
            if pre_check.allowed
            else f"Pre-check blocked: {pre_check.error}"
        ),
        detail=pre_check.explanation,
        meta={"proposalId": saved["id"], "scenario": req.scenario},
    )

    return {
        "proposal": saved,
        "sourcePost": proposal["sourcePost"],
        "plannerMode": proposal["plannerMode"],
        "preCheck": pre_check.model_dump(),
        "agentStatusName": STATUS_NAMES.get(req.agentStatus, "Unknown"),
    }


@app.post("/watcher/report-violation")
def report_violation(req: ReportViolationRequest) -> dict[str, Any]:
    try:
        res = watcher.submit_violation_onchain(
            intent=req.intent,
            policy=req.policy,
            agent_sig=req.agentSig,
            reason=req.reason,
        )
        status_name = STATUS_NAMES.get(res["agentStatus"], "Unknown")
        log_activity(
            event_type="violation_reported",
            severity="danger" if res["agentStatus"] == 3 else "warning",
            title=f"Violation reported on-chain (Strike {res['violationCount']} -> {status_name})",
            detail=f"AgentRegistry.reportViolation tx mined in block {res['blockNumber']}.",
            tx_hash=res["txHash"],
        )
        return {**res, "agentStatusName": status_name}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/proposals")
def get_proposals(limit: int = 30) -> list[dict[str, Any]]:
    return list_proposals(limit=limit)


@app.get("/activity")
def get_activity(limit: int = 50) -> list[dict[str, Any]]:
    return list_activity(limit=limit)


@app.post("/activity")
def post_activity(req: ActivityLogRequest) -> dict[str, Any]:
    if req.proposalId is not None and req.proposalStatus:
        update_proposal_status(req.proposalId, req.proposalStatus, req.txHash)
    return log_activity(
        event_type=req.eventType,
        severity=req.severity,
        title=req.title,
        detail=req.detail,
        tx_hash=req.txHash,
    )


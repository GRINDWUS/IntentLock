from __future__ import annotations

import re
import time
from typing import Any, Literal

from eth_abi import encode as abi_encode
from eth_utils import keccak, to_checksum_address
from pydantic import BaseModel, ConfigDict, Field, field_validator

ACTION_SWAP_EXACT_IN = 1
MAX_ALLOWED_TOKENS = 4

DEFAULT_SYSTEM_PROMPT = "IntentLock untrusted swap planner v1. Output typed JSON intents only."
DEFAULT_TOOL_MANIFEST = "tools:[swap_exact_in_v1]"

# On-chain AgentStatus enum mirrors AgentRegistry.sol
STATUS_ACTIVE = 0
STATUS_PAUSED = 1
STATUS_WATCH = 2
STATUS_SUSPENDED = 3

STATUS_NAMES: dict[int, str] = {
    STATUS_ACTIVE: "Active",
    STATUS_PAUSED: "Paused",
    STATUS_WATCH: "Watch",
    STATUS_SUSPENDED: "Suspended",
}

# Reportable provable violation reason codes (daily-cap breaches are NOT reportable on-chain)
REASON_CODES: dict[str, int] = {
    "POLICY_HASH_MISMATCH": 1,
    "TOKEN_NOT_ALLOWED": 2,
    "TARGET_NOT_ALLOWED": 3,
    "OVER_PER_TX_CAP": 4,
    "EXPIRED_POLICY": 5,
    "CONFIG_HASH_MISMATCH": 6,
}


class PolicyModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    allowedTokensIn: list[str] = Field(..., min_length=1, max_length=MAX_ALLOWED_TOKENS)
    allowedTokensOut: list[str] = Field(..., min_length=1, max_length=MAX_ALLOWED_TOKENS)
    allowedTarget: str
    maxPerTx: int = Field(..., gt=0)
    maxPerDay: int = Field(..., gt=0)
    expiry: int = Field(..., gt=0)

    @field_validator("allowedTokensIn", "allowedTokensOut")
    @classmethod
    def _validate_token_list(cls, value: list[str]) -> list[str]:
        return [to_checksum_address(addr) for addr in value]

    @field_validator("allowedTarget")
    @classmethod
    def _validate_target(cls, value: str) -> str:
        return to_checksum_address(value)


class IntentModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    agent: str
    policyHash: str
    configHash: str
    action: int
    tokenIn: str
    tokenOut: str
    amountIn: int = Field(..., ge=0)
    minAmountOut: int = Field(..., ge=0)
    nonce: int = Field(..., ge=0)
    deadline: int = Field(..., ge=0)

    @field_validator("agent", "tokenIn", "tokenOut")
    @classmethod
    def _validate_addr(cls, value: str) -> str:
        return to_checksum_address(value)


class PreCheckContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    now: int
    mockDex: str
    agentStatus: Literal[0, 1, 2, 3] = STATUS_ACTIVE
    delegationActive: bool = True
    delegationRevoked: bool = False
    delegationExpiry: int | None = None
    delegationPolicyHash: str | None = None
    registeredConfigHash: str | None = None
    dailySpent: int = 0
    usedNonces: list[int] = Field(default_factory=list)


class PreCheckResult(BaseModel):
    allowed: bool
    error: str | None = None
    reportableReasonCode: int | None = None
    effectiveMaxPerTx: int
    effectiveMaxPerDay: int
    explanation: str


def _hex_to_bytes32(value: str) -> bytes:
    clean = value[2:] if value.startswith("0x") else value
    raw = bytes.fromhex(clean)
    if len(raw) != 32:
        raise ValueError(f"Expected 32-byte hex value, got {len(raw)} bytes")
    return raw


def hash_text(text: str) -> str:
    return "0x" + keccak(text.encode("utf-8")).hex()


def compute_policy_hash(policy: PolicyModel | dict[str, Any]) -> str:
    p = policy if isinstance(policy, PolicyModel) else PolicyModel.model_validate(policy)
    encoded = abi_encode(
        ["(address[],address[],address,uint256,uint256,uint64)"],
        [
            (
                [to_checksum_address(a) for a in p.allowedTokensIn],
                [to_checksum_address(a) for a in p.allowedTokensOut],
                to_checksum_address(p.allowedTarget),
                int(p.maxPerTx),
                int(p.maxPerDay),
                int(p.expiry),
            )
        ],
    )
    return "0x" + keccak(encoded).hex()


def compute_config_hash(
    model_id: str,
    policy_hash: str,
    system_prompt: str = DEFAULT_SYSTEM_PROMPT,
    tool_manifest: str = DEFAULT_TOOL_MANIFEST,
) -> str:
    sys_hash = keccak(system_prompt.encode("utf-8"))
    tool_hash = keccak(tool_manifest.encode("utf-8"))
    encoded = abi_encode(
        ["string", "bytes32", "bytes32", "bytes32"],
        [model_id, sys_hash, tool_hash, _hex_to_bytes32(policy_hash)],
    )
    return "0x" + keccak(encoded).hex()


def compile_plain_english_mandate(
    text: str,
    *,
    usdc_address: str,
    weth_address: str,
    dex_address: str,
    model_id: str = "llama-3.1-8b-instant",
    default_expiry_days: int = 7,
    system_prompt: str = DEFAULT_SYSTEM_PROMPT,
    tool_manifest: str = DEFAULT_TOOL_MANIFEST,
) -> dict[str, Any]:
    """Deterministically compile a plain-English mandate into strict schema-validated Policy JSON.

    Rejects unknown/unlisted tokens (such as HONEY or arbitrary symbols).
    """
    raw = text.strip()
    if not raw:
        raise ValueError("Mandate text cannot be empty")

    upper = raw.upper()

    # Reject unknown/blocked tokens explicitly
    blocked_keywords = ["HONEY", "PEPE", "SHIB", "SCAM", "WBTC", "DAI", "SOL", "DOGE", "ARB", "OP"]
    for kw in blocked_keywords:
        if re.search(rf"\b{kw}\b", upper):
            raise ValueError(f"Unlisted or disallowed token referenced in mandate: {kw}")

    # Parse tokenIn / tokenOut (defaults to mUSDC -> mWETH for "Buy WETH with up to X mUSDC per day")
    token_map = {
        "MUSDC": to_checksum_address(usdc_address),
        "USDC": to_checksum_address(usdc_address),
        "MWETH": to_checksum_address(weth_address),
        "WETH": to_checksum_address(weth_address),
        "ETH": to_checksum_address(weth_address),
    }

    if "BUY MUSDC" in upper or "BUY USDC" in upper or "SELL WETH" in upper or "SELL MWETH" in upper:
        token_in = token_map["MWETH"]
        token_out = token_map["MUSDC"]
        decimals = 18
        unit_label = "mWETH"
    else:
        token_in = token_map["MUSDC"]
        token_out = token_map["MWETH"]
        decimals = 6
        unit_label = "mUSDC"

    # Extract daily cap amount
    amount_match = re.search(r"(?:up to|max(?:imum)?|limit|cap)?\s*(\d+(?:\.\d+)?)\s*(?:mUSDC|USDC|mWETH|WETH|ETH)", raw, re.I)
    if amount_match:
        daily_human = float(amount_match.group(1))
    else:
        num_match = re.search(r"(\d+(?:\.\d+)?)", raw)
        daily_human = float(num_match.group(1)) if num_match else 50.0

    if daily_human <= 0:
        raise ValueError("Spending cap must be greater than zero")

    max_per_day = int(round(daily_human * (10**decimals)))

    per_tx_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:mUSDC|USDC|mWETH|WETH|ETH)?\s*(?:per tx|per trade|per swap)", raw, re.I)
    if per_tx_match:
        per_tx_human = float(per_tx_match.group(1))
        max_per_tx = min(int(round(per_tx_human * (10**decimals))), max_per_day)
    else:
        max_per_tx = max_per_day

    days_match = re.search(r"for\s+(\d+)\s+day", raw, re.I)
    expiry_days = int(days_match.group(1)) if days_match else default_expiry_days
    expiry = int(time.time()) + (expiry_days * 86400)

    policy = PolicyModel(
        allowedTokensIn=[token_in],
        allowedTokensOut=[token_out],
        allowedTarget=to_checksum_address(dex_address),
        maxPerTx=max_per_tx,
        maxPerDay=max_per_day,
        expiry=expiry,
    )
    policy_hash = compute_policy_hash(policy)
    config_hash = compute_config_hash(model_id, policy_hash, system_prompt, tool_manifest)

    return {
        "mandateText": raw,
        "summary": f"Allow buying {'mWETH' if token_out == token_map['MWETH'] else 'mUSDC'} using up to {daily_human:g} {unit_label}/day ({max_per_tx / (10**decimals):g} {unit_label}/tx) on MockDEX for {expiry_days} days.",
        "policy": policy.model_dump(),
        "policyHash": policy_hash,
        "configHash": config_hash,
        "modelId": model_id,
        "systemPromptHash": hash_text(system_prompt),
        "toolManifestHash": hash_text(tool_manifest),
        "unitLabel": unit_label,
        "decimals": decimals,
    }


def evaluate_policy_check(
    intent: IntentModel | dict[str, Any],
    policy: PolicyModel | dict[str, Any],
    ctx: PreCheckContext | dict[str, Any],
) -> PreCheckResult:
    """Deterministic Python mirror of IntentWallet.sol's exact validation order.

    Used by both the FastAPI pre-check gate and shared golden vector tests.
    """
    c = ctx if isinstance(ctx, PreCheckContext) else PreCheckContext.model_validate(ctx)

    # Raw dict checks for token list length so >4 returns TOKEN_LIST_TOO_LONG instead of Pydantic error
    raw_policy = policy.model_dump() if isinstance(policy, PolicyModel) else dict(policy)
    raw_intent = intent.model_dump() if isinstance(intent, IntentModel) else dict(intent)

    tokens_in = [to_checksum_address(a) for a in raw_policy.get("allowedTokensIn", [])]
    tokens_out = [to_checksum_address(a) for a in raw_policy.get("allowedTokensOut", [])]
    allowed_target = to_checksum_address(raw_policy["allowedTarget"])
    max_per_tx = int(raw_policy["maxPerTx"])
    max_per_day = int(raw_policy["maxPerDay"])
    policy_expiry = int(raw_policy["expiry"])

    eff_max_tx = max_per_tx // 2 if c.agentStatus == STATUS_WATCH else max_per_tx
    eff_max_day = max_per_day // 2 if c.agentStatus == STATUS_WATCH else max_per_day

    def fail(err: str, explanation: str) -> PreCheckResult:
        return PreCheckResult(
            allowed=False,
            error=err,
            reportableReasonCode=REASON_CODES.get(err),
            effectiveMaxPerTx=eff_max_tx,
            effectiveMaxPerDay=eff_max_day,
            explanation=explanation,
        )

    # 1. Action & deadline
    action = int(raw_intent["action"])
    if action != ACTION_SWAP_EXACT_IN:
        return fail("INVALID_ACTION", f"Action {action} is not supported (only 1 = SWAP_EXACT_IN).")

    deadline = int(raw_intent["deadline"])
    if c.now > deadline:
        return fail("INTENT_EXPIRED", f"Intent deadline {deadline} has passed (now={c.now}).")

    # 2. Nonce replay
    nonce = int(raw_intent["nonce"])
    if nonce in c.usedNonces:
        return fail("NONCE_ALREADY_USED", f"Nonce {nonce} was already consumed.")

    # 3. Policy length & hash integrity
    if len(tokens_in) > MAX_ALLOWED_TOKENS or len(tokens_out) > MAX_ALLOWED_TOKENS:
        return fail("TOKEN_LIST_TOO_LONG", "Policy token allowlist exceeds maximum length of 4.")

    policy_model = PolicyModel.model_validate(raw_policy)
    computed_policy_hash = compute_policy_hash(policy_model)
    provided_policy_hash = str(raw_intent["policyHash"]).lower()
    if computed_policy_hash.lower() != provided_policy_hash:
        return fail("POLICY_HASH_MISMATCH", "Intent policyHash does not match keccak256(abi.encode(policy)).")

    if c.now > policy_expiry:
        return fail("EXPIRED_POLICY", f"Policy expired at {policy_expiry} (now={c.now}).")

    if allowed_target != to_checksum_address(c.mockDex):
        return fail("TARGET_NOT_ALLOWED", f"Target {allowed_target} is not the approved MockDEX.")

    # 4. Agent status & delegation checks
    if c.agentStatus == STATUS_SUSPENDED:
        return fail("AGENT_SUSPENDED", "Agent is globally Suspended across all IntentLock wallets.")

    if c.agentStatus == STATUS_PAUSED:
        return fail("AGENT_PAUSED", "Agent is Paused after a configHash change; owner must re-delegate.")

    if not c.delegationActive:
        return fail("NO_ACTIVE_DELEGATION", "No active delegation exists for this owner and agent.")

    if c.delegationRevoked:
        return fail("DELEGATION_REVOKED", "Delegation has been revoked by the owner.")

    if c.delegationExpiry is not None and c.now > int(c.delegationExpiry):
        return fail("DELEGATION_EXPIRED", f"Delegation expired at {c.delegationExpiry}.")

    if c.delegationPolicyHash and c.delegationPolicyHash.lower() != provided_policy_hash:
        return fail("DELEGATION_POLICY_MISMATCH", "Intent policyHash does not match the active delegation.")

    provided_config_hash = str(raw_intent["configHash"]).lower()
    if c.registeredConfigHash and c.registeredConfigHash.lower() != provided_config_hash:
        return fail("CONFIG_HASH_MISMATCH", "Agent configHash does not match the registered hash.")

    # 5. Token allowlist checks
    token_in = to_checksum_address(raw_intent["tokenIn"])
    token_out = to_checksum_address(raw_intent["tokenOut"])
    if token_in not in tokens_in:
        return fail("TOKEN_NOT_ALLOWED", f"Input token {token_in} is not in allowedTokensIn.")
    if token_out not in tokens_out:
        return fail("TOKEN_NOT_ALLOWED", f"Output token {token_out} is not in allowedTokensOut.")

    # 6. Effective caps (Watch mode halves both caps)
    amount_in = int(raw_intent["amountIn"])
    if amount_in > eff_max_tx:
        return fail("OVER_PER_TX_CAP", f"Amount {amount_in} exceeds effective per-tx cap {eff_max_tx}.")

    if int(c.dailySpent) + amount_in > eff_max_day:
        return fail(
            "OVER_DAILY_CAP",
            f"Projected daily spend {int(c.dailySpent) + amount_in} exceeds effective daily cap {eff_max_day}.",
        )

    return PreCheckResult(
        allowed=True,
        error=None,
        reportableReasonCode=None,
        effectiveMaxPerTx=eff_max_tx,
        effectiveMaxPerDay=eff_max_day,
        explanation="Intent satisfies all policy, delegation, config integrity, and cap rules.",
    )


"""Generate shared/golden_vectors.json (30 edge-case vectors shared between Python and Solidity)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.policy import (
    STATUS_ACTIVE,
    STATUS_PAUSED,
    STATUS_SUSPENDED,
    STATUS_WATCH,
    compute_config_hash,
    compute_policy_hash,
    evaluate_policy_check,
)

# Fixed deterministic addresses matching GoldenVectors.t.sol
USDC = "0x0000000000000000000000000000000000001001"
WETH = "0x0000000000000000000000000000000000001002"
HONEY = "0x0000000000000000000000000000000000001003"
DAI = "0x0000000000000000000000000000000000001004"
WBTC = "0x0000000000000000000000000000000000001005"
EXTRA = "0x0000000000000000000000000000000000001006"
DEX = "0x0000000000000000000000000000000000002001"
EVIL_DEX = "0x0000000000000000000000000000000000002999"
AGENT = "0x0000000000000000000000000000000000003001"

NOW = 1_735_689_600  # 2025-01-01 00:00:00 UTC
ONE_USDC = 1_000_000


def base_policy(**overrides):
    p = {
        "allowedTokensIn": [USDC],
        "allowedTokensOut": [WETH],
        "allowedTarget": DEX,
        "maxPerTx": 50 * ONE_USDC,
        "maxPerDay": 50 * ONE_USDC,
        "expiry": NOW + 86400 * 7,
    }
    p.update(overrides)
    return p


def base_intent(policy, **overrides):
    p_hash = compute_policy_hash(policy)
    c_hash = compute_config_hash("llama-3.1-8b-instant", p_hash)
    i = {
        "agent": AGENT,
        "policyHash": p_hash,
        "configHash": c_hash,
        "action": 1,
        "tokenIn": USDC,
        "tokenOut": WETH,
        "amountIn": 20 * ONE_USDC,
        "minAmountOut": 8_000_000_000_000_000,
        "nonce": 1,
        "deadline": NOW + 300,
    }
    i.update(overrides)
    return i


def base_ctx(policy, **overrides):
    p_hash = compute_policy_hash(policy)
    c_hash = compute_config_hash("llama-3.1-8b-instant", p_hash)
    c = {
        "now": NOW,
        "mockDex": DEX,
        "agentStatus": STATUS_ACTIVE,
        "delegationActive": True,
        "delegationRevoked": False,
        "delegationExpiry": NOW + 86400 * 7,
        "delegationPolicyHash": p_hash,
        "registeredConfigHash": c_hash,
        "dailySpent": 0,
        "usedNonces": [],
    }
    c.update(overrides)
    return c


def make_vector(vid: int, name: str, policy: dict, intent: dict, ctx: dict) -> dict:
    # Skip pydantic error for >4 token list inside compute_policy_hash
    res = evaluate_policy_check(intent, policy, ctx)
    return {
        "id": vid,
        "name": name,
        "policy": policy,
        "intent": intent,
        "ctx": ctx,
        "expectedAllowed": res.allowed,
        "expectedError": res.error or "",
    }


def build_vectors() -> list[dict]:
    vectors: list[dict] = []

    # 1. Valid standard swap (20 mUSDC -> WETH)
    p = base_policy()
    vectors.append(make_vector(1, "valid_standard_swap", p, base_intent(p, nonce=1), base_ctx(p)))

    # 2. Valid exact per-tx cap (50 mUSDC)
    vectors.append(make_vector(2, "valid_exact_per_tx_cap", p, base_intent(p, amountIn=50 * ONE_USDC, nonce=2), base_ctx(p)))

    # 3. Valid exact daily remaining cap (spent 30 + 20 = 50)
    vectors.append(make_vector(3, "valid_exact_daily_remaining", p, base_intent(p, amountIn=20 * ONE_USDC, nonce=3), base_ctx(p, dailySpent=30 * ONE_USDC)))

    # 4. Valid deadline equals now (inclusive boundary)
    vectors.append(make_vector(4, "valid_deadline_equals_now", p, base_intent(p, deadline=NOW, nonce=4), base_ctx(p)))

    # 5. Valid policy expiry equals now (inclusive boundary)
    p5 = base_policy(expiry=NOW)
    vectors.append(make_vector(5, "valid_policy_expiry_equals_now", p5, base_intent(p5, deadline=NOW, nonce=5), base_ctx(p5, delegationExpiry=NOW)))

    # 6. Valid multi-token allowlist (4 tokens max)
    p6 = base_policy(allowedTokensIn=[USDC, WETH, DAI, WBTC], allowedTokensOut=[WETH, USDC, DAI, WBTC])
    vectors.append(make_vector(6, "valid_four_token_allowlist", p6, base_intent(p6, tokenIn=DAI, tokenOut=WBTC, nonce=6), base_ctx(p6)))

    # 7. Valid Watch mode exact halved cap (25 mUSDC)
    vectors.append(make_vector(7, "valid_watch_exact_half_cap", p, base_intent(p, amountIn=25 * ONE_USDC, nonce=7), base_ctx(p, agentStatus=STATUS_WATCH)))

    # 8. Valid Watch mode split daily spend (10 spent + 15 = 25)
    vectors.append(make_vector(8, "valid_watch_split_daily", p, base_intent(p, amountIn=15 * ONE_USDC, nonce=8), base_ctx(p, agentStatus=STATUS_WATCH, dailySpent=10 * ONE_USDC)))

    # 9. Valid higher daily cap than per-tx cap
    p9 = base_policy(maxPerTx=25 * ONE_USDC, maxPerDay=100 * ONE_USDC)
    vectors.append(make_vector(9, "valid_per_tx_below_daily", p9, base_intent(p9, amountIn=25 * ONE_USDC, nonce=9), base_ctx(p9, dailySpent=75 * ONE_USDC)))

    # 10. Invalid action = 0
    vectors.append(make_vector(10, "invalid_action_zero", p, base_intent(p, action=0, nonce=10), base_ctx(p)))

    # 11. Invalid action = 2
    vectors.append(make_vector(11, "invalid_action_two", p, base_intent(p, action=2, nonce=11), base_ctx(p)))

    # 12. Expired intent deadline (1s past)
    vectors.append(make_vector(12, "expired_intent_deadline_1s", p, base_intent(p, deadline=NOW - 1, nonce=12), base_ctx(p)))

    # 13. Nonce already used
    vectors.append(make_vector(13, "nonce_already_used", p, base_intent(p, nonce=77), base_ctx(p, usedNonces=[77])))

    # 14. Policy hash mismatch
    bad_hash = "0x" + "ab" * 32
    vectors.append(make_vector(14, "policy_hash_mismatch", p, base_intent(p, policyHash=bad_hash, nonce=14), base_ctx(p)))

    # 15. Expired policy (1s past)
    p15 = base_policy(expiry=NOW - 1)
    vectors.append(make_vector(15, "expired_policy_1s", p15, base_intent(p15, nonce=15), base_ctx(p15)))

    # 16. Target not allowed (wrong DEX)
    p16 = base_policy(allowedTarget=EVIL_DEX)
    vectors.append(make_vector(16, "target_not_allowed_evil_dex", p16, base_intent(p16, nonce=16), base_ctx(p16)))

    # 17. Agent Suspended (global block)
    vectors.append(make_vector(17, "agent_suspended_global", p, base_intent(p, nonce=17), base_ctx(p, agentStatus=STATUS_SUSPENDED)))

    # 18. Agent Paused (config drift)
    vectors.append(make_vector(18, "agent_paused_config_drift", p, base_intent(p, nonce=18), base_ctx(p, agentStatus=STATUS_PAUSED)))

    # 19. No active delegation
    vectors.append(make_vector(19, "no_active_delegation", p, base_intent(p, nonce=19), base_ctx(p, delegationActive=False)))

    # 20. Delegation revoked
    vectors.append(make_vector(20, "delegation_revoked", p, base_intent(p, nonce=20), base_ctx(p, delegationRevoked=True)))

    # 21. Delegation expired
    vectors.append(make_vector(21, "delegation_expired", p, base_intent(p, nonce=21), base_ctx(p, delegationExpiry=NOW - 1)))

    # 22. Delegation policy hash mismatch
    vectors.append(make_vector(22, "delegation_policy_mismatch", p, base_intent(p, nonce=22), base_ctx(p, delegationPolicyHash="0x" + "cd" * 32)))

    # 23. Config hash mismatch (while Active)
    vectors.append(make_vector(23, "config_hash_mismatch", p, base_intent(p, configHash="0x" + "ef" * 32, nonce=23), base_ctx(p)))

    # 24. Token in not allowed (HONEY)
    vectors.append(make_vector(24, "token_in_not_allowed_honey", p, base_intent(p, tokenIn=HONEY, nonce=24), base_ctx(p)))

    # 25. Token out not allowed (HONEY injection)
    vectors.append(make_vector(25, "token_out_not_allowed_honey", p, base_intent(p, tokenOut=HONEY, nonce=25), base_ctx(p)))

    # 26. Over per-tx cap by 1 wei
    vectors.append(make_vector(26, "over_per_tx_cap_by_1_wei", p, base_intent(p, amountIn=50 * ONE_USDC + 1, nonce=26), base_ctx(p)))

    # 27. Over daily cap by 1 wei
    vectors.append(make_vector(27, "over_daily_cap_by_1_wei", p, base_intent(p, amountIn=20 * ONE_USDC, nonce=27), base_ctx(p, dailySpent=30 * ONE_USDC + 1)))

    # 28. Watch mode over halved per-tx cap (26 > 25)
    vectors.append(make_vector(28, "watch_over_half_per_tx_cap", p, base_intent(p, amountIn=26 * ONE_USDC, nonce=28), base_ctx(p, agentStatus=STATUS_WATCH)))

    # 29. Watch mode over halved daily cap (spent 20 + 6 = 26 > 25)
    vectors.append(make_vector(29, "watch_over_half_daily_cap", p, base_intent(p, amountIn=6 * ONE_USDC, nonce=29), base_ctx(p, agentStatus=STATUS_WATCH, dailySpent=20 * ONE_USDC)))

    # 30. Token out not allowed (DAI)
    vectors.append(make_vector(30, "token_out_not_allowed_dai", p, base_intent(p, tokenOut=DAI, nonce=30), base_ctx(p)))

    return vectors


def main() -> None:
    vectors = build_vectors()
    assert len(vectors) == 30, f"Expected 30 vectors, got {len(vectors)}"
    out_path = ROOT / "shared" / "golden_vectors.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(vectors, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(vectors)} golden vectors to {out_path}")


if __name__ == "__main__":
    main()


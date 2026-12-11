from __future__ import annotations

from typing import Any

from eth_account import Account
from eth_utils import to_checksum_address
from web3 import Web3

from .config import settings

AGENT_REGISTRY_REPORT_ABI = [
    {
        "inputs": [
            {
                "components": [
                    {"name": "agent", "type": "address"},
                    {"name": "policyHash", "type": "bytes32"},
                    {"name": "configHash", "type": "bytes32"},
                    {"name": "action", "type": "uint8"},
                    {"name": "tokenIn", "type": "address"},
                    {"name": "tokenOut", "type": "address"},
                    {"name": "amountIn", "type": "uint256"},
                    {"name": "minAmountOut", "type": "uint256"},
                    {"name": "nonce", "type": "uint256"},
                    {"name": "deadline", "type": "uint256"},
                ],
                "name": "i",
                "type": "tuple",
            },
            {
                "components": [
                    {"name": "allowedTokensIn", "type": "address[]"},
                    {"name": "allowedTokensOut", "type": "address[]"},
                    {"name": "allowedTarget", "type": "address"},
                    {"name": "maxPerTx", "type": "uint256"},
                    {"name": "maxPerDay", "type": "uint256"},
                    {"name": "expiry", "type": "uint64"},
                ],
                "name": "p",
                "type": "tuple",
            },
            {"name": "agentSig", "type": "bytes"},
            {"name": "reason", "type": "uint8"},
        ],
        "name": "reportViolation",
        "outputs": [],
        "stateMutability": "nonpayable",
        "type": "function",
    },
    {
        "inputs": [{"name": "agent", "type": "address"}],
        "name": "violationCount",
        "outputs": [{"name": "", "type": "uint256"}],
        "stateMutability": "view",
        "type": "function",
    },
    {
        "inputs": [{"name": "agent", "type": "address"}],
        "name": "status",
        "outputs": [{"name": "", "type": "uint8"}],
        "stateMutability": "view",
        "type": "function",
    },
]


class ViolationWatcher:
    """Permissionless watcher that submits agent-signed violation proofs to AgentRegistry.reportViolation."""

    def __init__(self) -> None:
        self._account = Account.from_key(settings.watcher_private_key)

    @property
    def address(self) -> str:
        return to_checksum_address(self._account.address)

    def submit_violation_onchain(
        self,
        *,
        intent: dict[str, Any],
        policy: dict[str, Any],
        agent_sig: str,
        reason: int,
    ) -> dict[str, Any]:
        w3 = Web3(Web3.HTTPProvider(settings.rpc_url))
        if not w3.is_connected():
            raise ConnectionError(f"Cannot connect to RPC at {settings.rpc_url}")

        registry = w3.eth.contract(
            address=to_checksum_address(settings.agent_registry_address),
            abi=AGENT_REGISTRY_REPORT_ABI,
        )

        intent_tuple = (
            to_checksum_address(intent["agent"]),
            bytes.fromhex(intent["policyHash"].removeprefix("0x")),
            bytes.fromhex(intent["configHash"].removeprefix("0x")),
            int(intent["action"]),
            to_checksum_address(intent["tokenIn"]),
            to_checksum_address(intent["tokenOut"]),
            int(intent["amountIn"]),
            int(intent["minAmountOut"]),
            int(intent["nonce"]),
            int(intent["deadline"]),
        )
        policy_tuple = (
            [to_checksum_address(a) for a in policy["allowedTokensIn"]],
            [to_checksum_address(a) for a in policy["allowedTokensOut"]],
            to_checksum_address(policy["allowedTarget"]),
            int(policy["maxPerTx"]),
            int(policy["maxPerDay"]),
            int(policy["expiry"]),
        )
        sig_bytes = bytes.fromhex(agent_sig.removeprefix("0x"))

        tx = registry.functions.reportViolation(
            intent_tuple, policy_tuple, sig_bytes, int(reason)
        ).build_transaction(
            {
                "from": self.address,
                "nonce": w3.eth.get_transaction_count(self.address),
                "chainId": w3.eth.chain_id,
                "gas": 300_000,
                "gasPrice": w3.eth.gas_price,
            }
        )
        signed = self._account.sign_transaction(tx)
        tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)
        receipt = w3.eth.wait_for_transaction_receipt(tx_hash)

        agent_addr = to_checksum_address(intent["agent"])
        new_count = registry.functions.violationCount(agent_addr).call()
        new_status = registry.functions.status(agent_addr).call()

        return {
            "txHash": tx_hash.hex(),
            "blockNumber": receipt["blockNumber"],
            "status": receipt["status"],
            "violationCount": int(new_count),
            "agentStatus": int(new_status),
        }


watcher = ViolationWatcher()


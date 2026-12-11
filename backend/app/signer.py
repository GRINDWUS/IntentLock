from __future__ import annotations

from typing import Any

from eth_account import Account
from eth_account.messages import encode_typed_data
from eth_utils import to_checksum_address

from .config import settings

INTENT_EIP712_TYPES = {
    "Intent": [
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
    ]
}


class AgentAttributionSigner:
    """Signs wallet-independent EIP-712 attribution digests for proposed intents.

    IMPORTANT: This signer NEVER holds user funds and NEVER signs fund-moving approvals.
    Its signature strictly attributes a proposal to the agent so violations are provable on-chain.
    """

    def __init__(self, private_key: str | None = None) -> None:
        self._pk = private_key or settings.agent_private_key
        self._account = Account.from_key(self._pk)

    @property
    def address(self) -> str:
        return to_checksum_address(self._account.address)

    def sign_agent_intent(
        self,
        intent: dict[str, Any],
        *,
        chain_id: int | None = None,
        registry_address: str | None = None,
    ) -> str:
        domain = {
            "name": "IntentLock",
            "version": "1",
            "chainId": int(chain_id if chain_id is not None else settings.chain_id),
            "verifyingContract": to_checksum_address(registry_address or settings.agent_registry_address),
        }
        message = {
            "agent": to_checksum_address(intent["agent"]),
            "policyHash": bytes.fromhex(intent["policyHash"].removeprefix("0x")),
            "configHash": bytes.fromhex(intent["configHash"].removeprefix("0x")),
            "action": int(intent["action"]),
            "tokenIn": to_checksum_address(intent["tokenIn"]),
            "tokenOut": to_checksum_address(intent["tokenOut"]),
            "amountIn": int(intent["amountIn"]),
            "minAmountOut": int(intent["minAmountOut"]),
            "nonce": int(intent["nonce"]),
            "deadline": int(intent["deadline"]),
        }
        signable = encode_typed_data(
            domain_data=domain,
            message_types=INTENT_EIP712_TYPES,
            message_data=message,
        )
        signed = self._account.sign_message(signable)
        return "0x" + signed.signature.hex()


agent_signer = AgentAttributionSigner()


from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    chain_id: int = int(os.getenv("CHAIN_ID", "31337"))
    rpc_url: str = os.getenv("RPC_URL", "http://127.0.0.1:8545")
    explorer_base_url: str = os.getenv("EXPLORER_BASE_URL", "https://sepolia.basescan.org")

    mock_usdc_address: str = os.getenv("MOCK_USDC_ADDRESS", "0x5FbDB2315678afecb367f032d93F642f64180aa3")
    mock_weth_address: str = os.getenv("MOCK_WETH_ADDRESS", "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512")
    honey_address: str = os.getenv("HONEY_ADDRESS", "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0")
    mock_dex_address: str = os.getenv("MOCK_DEX_ADDRESS", "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9")
    agent_registry_address: str = os.getenv("AGENT_REGISTRY_ADDRESS", "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9")
    intent_wallet_address: str = os.getenv("INTENT_WALLET_ADDRESS", "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707")
    intent_wallet2_address: str = os.getenv("INTENT_WALLET2_ADDRESS", "0x0165878A594ca255338adfa4d48449f69242Eb8F")

    # Attribution-only agent key (Anvil account #2 default for local demo)
    agent_private_key: str = os.getenv(
        "AGENT_PRIVATE_KEY",
        "0x5de4111afa1a4b94908f8310eb7eb1787b8f64d2a1b43b8c6b9d8b3e8a4e3d21",
    )
    # Watcher reporter key (Anvil account #3 default for local demo)
    watcher_private_key: str = os.getenv(
        "WATCHER_PRIVATE_KEY",
        "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
    )

    planner_mode: str = os.getenv("PLANNER_MODE", "demo_deterministic")
    groq_api_key: str = os.getenv("GROQ_API_KEY", "")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    llm_model_id: str = os.getenv("LLM_MODEL_ID", "llama-3.1-8b-instant")

    soulverse_mode: str = os.getenv("SOULVERSE_MODE", "mock")
    soulverse_api_base_url: str = os.getenv("SOULVERSE_API_BASE_URL", "https://sandbox.soulverse.example/api/v1")
    soulverse_api_key: str = os.getenv("SOULVERSE_API_KEY", "")

    db_path: str = os.getenv("DB_PATH", str(BASE_DIR / "intentlock.db"))
    cors_origins: list[str] = field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
            ).split(",")
            if origin.strip()
        ]
    )


settings = Settings()


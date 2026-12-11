# IntentLock

On-chain identity, scoped delegation, and intent-enforcement firewall for AI agent wallets on **Base Sepolia** (and local **Anvil**).

> **Testnet & Synthetic Data Only:** Uses synthetic ERC-20 tokens (`MockUSDC`, `MockWETH`, transfer-restricted `HONEY`), a fixed-rate `MockDEX`, and synthetic governance posts. The LLM planner never holds keys, signs transactions, or approves fund movements—every `executeIntent` requires the human owner's EIP-712 signature.

## Repository Layout

```text
IntentLock/
├── contracts/          # Foundry (Solidity ^0.8.24 + OpenZeppelin)
│   ├── src/            # IntentWallet, AgentRegistry, MockTokens, MockDEX
│   ├── test/           # IntentLock.t.sol + GoldenVectors.t.sol
│   └── script/Deploy.s.sol
├── shared/
│   └── golden_vectors.json   # 30 shared policy-check vectors (Solidity + Python)
├── backend/            # FastAPI + SQLite + web3.py
│   ├── app/            # policy, planner, signer, soulverse, watcher, db, main
│   └── tests/          # test_golden_vectors.py
└── frontend/           # Next.js (App Router) + Tailwind + wagmi + viem
    └── src/app/        # /, /mandate, /delegations, /approvals, /activity, /demo
```

## Quick Start (Local Anvil — 4 Terminals)

> On Windows PowerShell, add `$env:USERPROFILE\.foundry\bin` to your `PATH` if `anvil` / `forge` are not recognized.

### 1. Start Local Anvil
```powershell
anvil --port 8545
```

### 2. Deploy Contracts
```powershell
cd D:\Projrcts\IntentLock\contracts
forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
```

Default deterministic addresses on a fresh Anvil instance (already pre-filled in `backend/.env.example` and `backend/.env`):
- `MockUSDC`: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- `MockWETH`: `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`
- `HONEY`: `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0`
- `MockDEX`: `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9`
- `AgentRegistry`: `0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6`
- `IntentWallet`: `0x8A791620dd6260079BF849Dc5567aDC3F2FdC318`
- `IntentWallet2`: `0x610178dA211FEF7D417bC0e6FeD39F05609AD788`

### 3. Start FastAPI Backend
If you haven't created `backend/.env` yet, copy `backend/.env.example` to `backend/.env`.
```powershell
cd D:\Projrcts\IntentLock\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Keep these demo toggles for reliable offline/live judging:
- `PLANNER_MODE=demo_deterministic` (or `groq` / `gemini` with API key in `backend/.env`)
- `SOULVERSE_MODE=mock` (or `sandbox` with `SOULVERSE_API_KEY` in `backend/.env`)

### 4. Start Next.js Frontend
If you haven't created `frontend/.env.local` yet, copy `frontend/.env.example` to `frontend/.env.local`.
```powershell
cd D:\Projrcts\IntentLock\frontend
npm run dev
```

Open **http://localhost:3000/demo** for the 6-scene interactive showcase:
1. **Verify & Delegate** (SoulID + consent-gated SoulScan + CMS VC + on-chain delegation)
2. **Allowed Swap** (`20 mUSDC -> WETH` with EIP-712 approval)
3. **Prompt Injection Blocked** (poisoned governance post -> `50 mUSDC -> HONEY` blocked off-chain & reverted on-chain with `TOKEN_NOT_ALLOWED`)
4. **Silent Config Swap Blocked** (`configHash` mismatch pauses agent until re-delegated)
5. **Graduated Enforcement** (Strike 1 -> `Watch` halves caps; Strike 3 -> global `Suspended` across wallets)
6. **Kill Switch** (1-tap Revoke blocks subsequent proposals immediately)

## Deploying to Base Sepolia Testnet

1. Deploy contracts with your funded Base Sepolia deployer key:
   ```powershell
   cd D:\Projrcts\IntentLock\contracts
   $env:DEPLOYER_PRIVATE_KEY="0xYOUR_TESTNET_PRIVATE_KEY"
   forge script script/Deploy.s.sol --rpc-url https://sepolia.base.org --broadcast
   ```
2. Update `backend/.env`:
   - `CHAIN_ID=84532`
   - `RPC_URL=https://sepolia.base.org`
   - Update all 7 deployed contract addresses from the script output.
   - Set funded testnet keys for `AGENT_PRIVATE_KEY` and `WATCHER_PRIVATE_KEY` (never commit `.env`).
3. Update `frontend/.env.local`:
   - `NEXT_PUBLIC_CHAIN_ID=84532`
   - `NEXT_PUBLIC_RPC_URL=https://sepolia.base.org`

## Verification Commands

```powershell
# Smart contracts + golden vectors (Foundry)
cd D:\Projrcts\IntentLock\contracts
forge test --summary

# Backend golden vectors (pytest)
cd D:\Projrcts\IntentLock\backend
.\.venv\Scripts\pytest.exe -v

# Frontend production build
cd D:\Projrcts\IntentLock\frontend
npm run build
```

## Security & Privacy Notes
- Never commit `.env`, `backend/.env`, `frontend/.env.local`, `contracts/.env`, or `*.db`.
- No secrets are placed in `frontend/` (`NEXT_PUBLIC_*` only holds public URLs and chain metadata).
- `SoulScan` requires explicit consent and stores only a boolean pass/fail result—never face images.

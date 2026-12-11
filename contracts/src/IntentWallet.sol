// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AgentRegistry, Intent, Policy} from "./AgentRegistry.sol";

interface IMockDEX {
    function swapExactIn(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external returns (uint256 amountOut);
}

/// @title IntentWallet
/// @notice On-chain intent-enforcement firewall for an AI agent wallet.
/// @dev Enforces human EIP-712 approval, agent attribution, delegation validity, configHash integrity,
///      token/target allowlists, Watch-mode halved caps, daily spending limits, and exact approvals.
contract IntentWallet is EIP712, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    uint8 public constant ACTION_SWAP_EXACT_IN = 1;
    uint256 public constant MAX_ALLOWED_TOKENS = 4;

    AgentRegistry public immutable registry;
    address public immutable mockDex;

    mapping(bytes32 => bool) public usedDigests;
    mapping(uint256 => bool) public usedNonces;
    mapping(uint256 => uint256) public dailySpent;

    // Explicit, human-readable custom errors (also referenced by shared golden vectors)
    error INVALID_ACTION(uint8 action);
    error INTENT_EXPIRED(uint256 deadline, uint256 currentTimestamp);
    error DIGEST_ALREADY_USED(bytes32 digest);
    error NONCE_ALREADY_USED(uint256 nonce);
    error POLICY_HASH_MISMATCH(bytes32 expected, bytes32 provided);
    error EXPIRED_POLICY(uint64 expiry, uint256 currentTimestamp);
    error TOKEN_LIST_TOO_LONG();
    error TARGET_NOT_ALLOWED(address target, address allowed);
    error INVALID_USER_SIGNATURE(address recovered, address expected);
    error INVALID_AGENT_SIGNATURE(address recovered, address expected);
    error AGENT_DID_NOT_REGISTERED(address agent);
    error AGENT_SUSPENDED(address agent);
    error AGENT_PAUSED(address agent);
    error NO_ACTIVE_DELEGATION(address owner, address agent);
    error DELEGATION_REVOKED(bytes32 delegationId);
    error DELEGATION_EXPIRED(bytes32 delegationId, uint64 expiry);
    error DELEGATION_POLICY_MISMATCH(bytes32 expected, bytes32 provided);
    error CONFIG_HASH_MISMATCH(bytes32 expected, bytes32 provided);
    error TOKEN_NOT_ALLOWED(address token);
    error OVER_PER_TX_CAP(uint256 amountIn, uint256 effMaxPerTx);
    error OVER_DAILY_CAP(uint256 projectedSpent, uint256 effMaxPerDay);

    event IntentExecuted(
        bytes32 indexed digest,
        address indexed agent,
        address indexed tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 nonce,
        bytes32 policyHash,
        bytes32 configHash
    );
    event Withdrawn(address indexed token, address indexed to, uint256 amount);

    constructor(address initialOwner, address _registry, address _mockDex)
        EIP712("IntentLock", "1")
        Ownable(initialOwner)
    {
        registry = AgentRegistry(_registry);
        mockDex = _mockDex;
    }

    /// @notice Compute the wallet-bound EIP-712 digest that the human owner signs.
    function intentDigest(Intent calldata i) public view returns (bytes32) {
        return _hashTypedDataV4(registry.hashIntent(i));
    }

    /// @notice Execute a human-approved, agent-attributed swap strictly within policy constraints.
    function executeIntent(
        Intent calldata i,
        Policy calldata p,
        bytes calldata userSig,
        bytes calldata agentSig
    ) external nonReentrant returns (uint256 amountOut) {
        // 1. Action & deadline checks
        if (i.action != ACTION_SWAP_EXACT_IN) revert INVALID_ACTION(i.action);
        if (block.timestamp > i.deadline) revert INTENT_EXPIRED(i.deadline, block.timestamp);

        // 2. Replay protection
        bytes32 digest = intentDigest(i);
        if (usedDigests[digest]) revert DIGEST_ALREADY_USED(digest);
        if (usedNonces[i.nonce]) revert NONCE_ALREADY_USED(i.nonce);

        // 3. Policy integrity & expiry
        bytes32 computedPolicyHash = keccak256(abi.encode(p));
        if (computedPolicyHash != i.policyHash) {
            revert POLICY_HASH_MISMATCH(computedPolicyHash, i.policyHash);
        }
        if (block.timestamp > p.expiry) revert EXPIRED_POLICY(p.expiry, block.timestamp);
        if (p.allowedTokensIn.length > MAX_ALLOWED_TOKENS || p.allowedTokensOut.length > MAX_ALLOWED_TOKENS) {
            revert TOKEN_LIST_TOO_LONG();
        }
        if (p.allowedTarget != mockDex) revert TARGET_NOT_ALLOWED(p.allowedTarget, mockDex);

        // 4. Dual-signature verification (human approval + agent attribution)
        address recoveredUser = ECDSA.recover(digest, userSig);
        if (recoveredUser != owner()) revert INVALID_USER_SIGNATURE(recoveredUser, owner());

        address recoveredAgent = ECDSA.recover(registry.agentIntentDigest(i), agentSig);
        if (recoveredAgent != i.agent || i.agent == address(0)) {
            revert INVALID_AGENT_SIGNATURE(recoveredAgent, i.agent);
        }

        // 5. Agent identity, status, delegation & configHash checks
        if (!registry.isAgentRegistered(i.agent)) revert AGENT_DID_NOT_REGISTERED(i.agent);

        AgentRegistry.AgentStatus st = registry.status(i.agent);
        if (st == AgentRegistry.AgentStatus.Suspended) revert AGENT_SUSPENDED(i.agent);
        if (st == AgentRegistry.AgentStatus.Paused) revert AGENT_PAUSED(i.agent);

        (bytes32 delId, AgentRegistry.Delegation memory d) = registry.getActiveDelegation(owner(), i.agent);
        if (delId == bytes32(0) || d.owner == address(0)) {
            revert NO_ACTIVE_DELEGATION(owner(), i.agent);
        }
        if (d.revoked) revert DELEGATION_REVOKED(delId);
        if (block.timestamp > d.expiry) revert DELEGATION_EXPIRED(delId, d.expiry);
        if (d.policyHash != i.policyHash) revert DELEGATION_POLICY_MISMATCH(d.policyHash, i.policyHash);

        bytes32 expectedConfig = registry.registeredConfigHash(i.agent);
        if (i.configHash != d.configHash || i.configHash != expectedConfig) {
            revert CONFIG_HASH_MISMATCH(expectedConfig, i.configHash);
        }

        // 6. Token allowlist checks
        if (!registry.tokenAllowed(p.allowedTokensIn, i.tokenIn)) revert TOKEN_NOT_ALLOWED(i.tokenIn);
        if (!registry.tokenAllowed(p.allowedTokensOut, i.tokenOut)) revert TOKEN_NOT_ALLOWED(i.tokenOut);

        // 7. Effective cap enforcement (Watch status halves both per-tx and daily caps)
        uint256 effMaxPerTx = st == AgentRegistry.AgentStatus.Watch ? p.maxPerTx / 2 : p.maxPerTx;
        uint256 effMaxPerDay = st == AgentRegistry.AgentStatus.Watch ? p.maxPerDay / 2 : p.maxPerDay;

        if (i.amountIn > effMaxPerTx) revert OVER_PER_TX_CAP(i.amountIn, effMaxPerTx);

        uint256 today = block.timestamp / 1 days;
        uint256 projected = dailySpent[today] + i.amountIn;
        if (projected > effMaxPerDay) revert OVER_DAILY_CAP(projected, effMaxPerDay);

        // 8. Checks-Effects-Interactions
        usedDigests[digest] = true;
        usedNonces[i.nonce] = true;
        dailySpent[today] = projected;

        // 9. Exact approval -> swap -> reset approval to 0
        IERC20(i.tokenIn).forceApprove(mockDex, i.amountIn);
        amountOut = IMockDEX(mockDex).swapExactIn(
            i.tokenIn,
            i.tokenOut,
            i.amountIn,
            i.minAmountOut,
            address(this)
        );
        IERC20(i.tokenIn).forceApprove(mockDex, 0);

        emit IntentExecuted(
            digest,
            i.agent,
            i.tokenIn,
            i.tokenOut,
            i.amountIn,
            amountOut,
            i.nonce,
            i.policyHash,
            i.configHash
        );
    }

    /// @notice Owner-only escape hatch to withdraw ERC-20 tokens at any time.
    function withdraw(address token, uint256 amount) external onlyOwner nonReentrant {
        IERC20(token).safeTransfer(owner(), amount);
        emit Withdrawn(token, owner(), amount);
    }

    function currentDay() external view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function spentToday() external view returns (uint256) {
        return dailySpent[block.timestamp / 1 days];
    }
}


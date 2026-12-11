// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Typed intent proposed by an AI agent and signed by both human owner and agent.
struct Intent {
    address agent;        // Agent address (DID hash stored in AgentRegistry)
    bytes32 policyHash;   // keccak256(abi.encode(policy))
    bytes32 configHash;   // keccak256(abi.encode(modelId, systemPromptHash, toolManifestHash, policyHash))
    uint8   action;       // 1 = SWAP_EXACT_IN (only supported action)
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 minAmountOut;
    uint256 nonce;
    uint256 deadline;     // Short window (e.g., 5 minutes) to bound revocation lag
}

/// @notice Scoped spending & routing policy bound to an agent delegation.
struct Policy {
    address[] allowedTokensIn;   // Max length 4
    address[] allowedTokensOut;  // Max length 4
    address   allowedTarget;     // MockDEX address only
    uint256   maxPerTx;
    uint256   maxPerDay;
    uint64    expiry;
}

/// @title AgentRegistry
/// @notice On-chain identity, scoped delegation, config-integrity, and graduated violation registry for AI agents.
contract AgentRegistry is EIP712, Ownable {
    enum AgentStatus {
        Active,
        Paused,
        Watch,
        Suspended
    }

    struct Delegation {
        address owner;
        address agent;
        bytes32 agentDidHash;
        bytes32 policyHash;
        bytes32 credentialHash;
        bytes32 configHash;
        uint64 expiry;
        bool revoked;
    }

    // Supported action
    uint8 public constant ACTION_SWAP_EXACT_IN = 1;
    uint256 public constant MAX_ALLOWED_TOKENS = 4;

    // Provable on-chain violation reason codes (daily-cap breaches are NOT reportable on-chain)
    uint8 public constant REASON_POLICY_HASH_MISMATCH = 1;
    uint8 public constant REASON_TOKEN_NOT_ALLOWED = 2;
    uint8 public constant REASON_TARGET_NOT_ALLOWED = 3;
    uint8 public constant REASON_OVER_PER_TX_CAP = 4;
    uint8 public constant REASON_EXPIRED_POLICY = 5;
    uint8 public constant REASON_CONFIG_HASH_MISMATCH = 6;

    bytes32 public constant INTENT_TYPEHASH = keccak256(
        "Intent(address agent,bytes32 policyHash,bytes32 configHash,uint8 action,address tokenIn,address tokenOut,uint256 amountIn,uint256 minAmountOut,uint256 nonce,uint256 deadline)"
    );

    // Custom errors
    error ZeroAddress();
    error InvalidExpiry();
    error AgentGloballySuspended(address agent);
    error DelegationNotFound(bytes32 delegationId);
    error NotDelegationOwner(address caller, address expected);
    error AlreadyRevoked(bytes32 delegationId);
    error UnauthorizedConfigUpdate(address caller);
    error InvalidAgentSignature(address recovered, address expected);
    error ViolationAlreadyReported(bytes32 digest);
    error ViolationNotProvable(uint8 reason);
    error InvalidReasonCode(uint8 reason);
    error AgentNotRegistered(address agent);

    // Optional canonical MockDEX target for provable TARGET_NOT_ALLOWED reports
    address public allowedDexTarget;

    // Agent-level global state
    mapping(address => bytes32) public agentDidHashes;
    mapping(address => bytes32) public registeredConfigHash;
    mapping(address => AgentStatus) private _agentStatus;
    mapping(address => uint256) public violationCount;
    mapping(bytes32 => bool) public reportedDigests;

    // Delegation records
    mapping(bytes32 => Delegation) public delegations;
    mapping(address => mapping(address => bytes32)) public activeDelegationId;
    uint256 public delegationCounter;

    // Events
    event AllowedDexTargetUpdated(address indexed target);
    event Delegated(
        bytes32 indexed delegationId,
        address indexed owner,
        address indexed agent,
        bytes32 agentDidHash,
        bytes32 policyHash,
        bytes32 credentialHash,
        bytes32 configHash,
        uint64 expiry
    );
    event DelegationRevoked(bytes32 indexed delegationId, address indexed owner, address indexed agent);
    event ConfigHashUpdated(
        address indexed agent,
        bytes32 oldConfigHash,
        bytes32 newConfigHash,
        AgentStatus newStatus
    );
    event ViolationReported(
        address indexed agent,
        address indexed reporter,
        bytes32 indexed digest,
        uint8 reason,
        uint256 newViolationCount,
        AgentStatus newStatus
    );
    event AgentReinstated(address indexed agent, address indexed by);

    constructor(address initialOwner, address _allowedDexTarget)
        EIP712("IntentLock", "1")
        Ownable(initialOwner)
    {
        allowedDexTarget = _allowedDexTarget;
        emit AllowedDexTargetUpdated(_allowedDexTarget);
    }

    function setAllowedDexTarget(address _allowedDexTarget) external onlyOwner {
        if (_allowedDexTarget == address(0)) revert ZeroAddress();
        allowedDexTarget = _allowedDexTarget;
        emit AllowedDexTargetUpdated(_allowedDexTarget);
    }

    /// @notice Register or renew a scoped delegation from `msg.sender` to `agent`.
    /// @dev Re-delegating with an updated `configHash` clears `Paused` status back to `Active`.
    ///      A globally `Suspended` agent cannot be reactivated by `delegate`; only `reinstate` can clear it.
    function delegate(
        address agent,
        bytes32 agentDidHash,
        bytes32 policyHash,
        bytes32 credentialHash,
        bytes32 configHash,
        uint64 expiry
    ) external returns (bytes32 delegationId) {
        if (agent == address(0)) revert ZeroAddress();
        if (expiry <= block.timestamp) revert InvalidExpiry();
        if (_agentStatus[agent] == AgentStatus.Suspended) revert AgentGloballySuspended(agent);

        // If this owner previously had an active delegation for the same agent, mark it revoked.
        bytes32 prevId = activeDelegationId[msg.sender][agent];
        if (prevId != bytes32(0) && !delegations[prevId].revoked) {
            delegations[prevId].revoked = true;
            emit DelegationRevoked(prevId, msg.sender, agent);
        }

        unchecked {
            delegationCounter++;
        }
        delegationId = keccak256(
            abi.encode(msg.sender, agent, policyHash, configHash, expiry, delegationCounter)
        );

        delegations[delegationId] = Delegation({
            owner: msg.sender,
            agent: agent,
            agentDidHash: agentDidHash,
            policyHash: policyHash,
            credentialHash: credentialHash,
            configHash: configHash,
            expiry: expiry,
            revoked: false
        });

        activeDelegationId[msg.sender][agent] = delegationId;
        agentDidHashes[agent] = agentDidHash;
        registeredConfigHash[agent] = configHash;

        // Re-delegation clears Paused status back to Active (Watch remains until owner calls reinstate)
        if (_agentStatus[agent] == AgentStatus.Paused) {
            _agentStatus[agent] = AgentStatus.Active;
        }

        emit Delegated(
            delegationId,
            msg.sender,
            agent,
            agentDidHash,
            policyHash,
            credentialHash,
            configHash,
            expiry
        );
    }

    /// @notice Immediately revoke a delegation. Only the delegation's human owner may call.
    function revokeDelegation(bytes32 delegationId) external {
        Delegation storage d = delegations[delegationId];
        if (d.owner == address(0)) revert DelegationNotFound(delegationId);
        if (d.owner != msg.sender) revert NotDelegationOwner(msg.sender, d.owner);
        if (d.revoked) revert AlreadyRevoked(delegationId);

        d.revoked = true;
        if (activeDelegationId[d.owner][d.agent] == delegationId) {
            activeDelegationId[d.owner][d.agent] = bytes32(0);
        }

        emit DelegationRevoked(delegationId, d.owner, d.agent);
    }

    /// @notice Update an agent's configHash. If changed, immediately pauses the agent until owner re-delegates.
    function updateConfigHash(address agent, bytes32 newConfigHash) external {
        if (agent == address(0)) revert ZeroAddress();
        if (agentDidHashes[agent] == bytes32(0)) revert AgentNotRegistered(agent);

        bool isAllowedCaller = (msg.sender == owner() || msg.sender == agent);
        if (!isAllowedCaller) {
            bytes32 delId = activeDelegationId[msg.sender][agent];
            if (delId != bytes32(0) && !delegations[delId].revoked) {
                isAllowedCaller = true;
            }
        }
        if (!isAllowedCaller) revert UnauthorizedConfigUpdate(msg.sender);

        bytes32 oldConfigHash = registeredConfigHash[agent];
        registeredConfigHash[agent] = newConfigHash;

        if (newConfigHash != oldConfigHash && _agentStatus[agent] != AgentStatus.Suspended) {
            _agentStatus[agent] = AgentStatus.Paused;
        }

        emit ConfigHashUpdated(agent, oldConfigHash, newConfigHash, _agentStatus[agent]);
    }

    /// @notice Permissionlessly report a provable violation signed by `i.agent`.
    /// @dev Deduplicates by `digest` so a single signed mistake cannot be counted twice.
    ///      Strike 1 -> Watch (effective caps halved in IntentWallet).
    ///      Strike 3 -> Suspended (globally blocked across ALL wallets).
    function reportViolation(
        Intent calldata i,
        Policy calldata p,
        bytes calldata agentSig,
        uint8 reason
    ) external {
        if (reason < REASON_POLICY_HASH_MISMATCH || reason > REASON_CONFIG_HASH_MISMATCH) {
            revert InvalidReasonCode(reason);
        }

        bytes32 digest = agentIntentDigest(i);
        if (reportedDigests[digest]) revert ViolationAlreadyReported(digest);

        address recovered = ECDSA.recover(digest, agentSig);
        if (recovered != i.agent || i.agent == address(0)) {
            revert InvalidAgentSignature(recovered, i.agent);
        }

        bool provable = _isViolationProvable(i, p, reason);
        if (!provable) revert ViolationNotProvable(reason);

        reportedDigests[digest] = true;
        uint256 count = ++violationCount[i.agent];

        if (count >= 3) {
            _agentStatus[i.agent] = AgentStatus.Suspended;
        } else if (count >= 1 && _agentStatus[i.agent] != AgentStatus.Suspended) {
            _agentStatus[i.agent] = AgentStatus.Watch;
        }

        emit ViolationReported(i.agent, msg.sender, digest, reason, count, _agentStatus[i.agent]);
    }

    /// @notice Human owner-only reinstatement that restores an agent to Active status and resets strikes.
    function reinstate(address agent) external onlyOwner {
        if (agent == address(0)) revert ZeroAddress();
        _agentStatus[agent] = AgentStatus.Active;
        violationCount[agent] = 0;
        emit AgentReinstated(agent, msg.sender);
    }

    function status(address agent) external view returns (AgentStatus) {
        return _agentStatus[agent];
    }

    function isAgentRegistered(address agent) external view returns (bool) {
        return agentDidHashes[agent] != bytes32(0);
    }

    function getDelegation(bytes32 delegationId) external view returns (Delegation memory) {
        return delegations[delegationId];
    }

    function getActiveDelegation(address walletOwner, address agent)
        external
        view
        returns (bytes32 delegationId, Delegation memory d)
    {
        delegationId = activeDelegationId[walletOwner][agent];
        if (delegationId != bytes32(0)) {
            d = delegations[delegationId];
        }
    }

    function hashPolicy(Policy calldata p) public pure returns (bytes32) {
        return keccak256(abi.encode(p));
    }

    function hashIntent(Intent calldata i) public pure returns (bytes32) {
        return keccak256(
            abi.encode(
                INTENT_TYPEHASH,
                i.agent,
                i.policyHash,
                i.configHash,
                i.action,
                i.tokenIn,
                i.tokenOut,
                i.amountIn,
                i.minAmountOut,
                i.nonce,
                i.deadline
            )
        );
    }

    /// @notice Canonical wallet-independent EIP-712 digest used for agent attribution & violation proofs.
    function agentIntentDigest(Intent calldata i) public view returns (bytes32) {
        return _hashTypedDataV4(hashIntent(i));
    }

    function tokenAllowed(address[] calldata list, address token) public pure returns (bool) {
        uint256 len = list.length;
        for (uint256 idx = 0; idx < len; idx++) {
            if (list[idx] == token) {
                return true;
            }
        }
        return false;
    }

    function _isViolationProvable(
        Intent calldata i,
        Policy calldata p,
        uint8 reason
    ) internal view returns (bool) {
        if (reason == REASON_POLICY_HASH_MISMATCH) {
            return keccak256(abi.encode(p)) != i.policyHash;
        }
        if (reason == REASON_TOKEN_NOT_ALLOWED) {
            return !tokenAllowed(p.allowedTokensIn, i.tokenIn)
                || !tokenAllowed(p.allowedTokensOut, i.tokenOut);
        }
        if (reason == REASON_TARGET_NOT_ALLOWED) {
            return allowedDexTarget != address(0) && p.allowedTarget != allowedDexTarget;
        }
        if (reason == REASON_OVER_PER_TX_CAP) {
            return i.amountIn > p.maxPerTx;
        }
        if (reason == REASON_EXPIRED_POLICY) {
            return block.timestamp > p.expiry || i.deadline > p.expiry;
        }
        if (reason == REASON_CONFIG_HASH_MISMATCH) {
            bytes32 expected = registeredConfigHash[i.agent];
            return expected != bytes32(0) && i.configHash != expected;
        }
        return false;
    }
}


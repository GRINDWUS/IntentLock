// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {MockUSDC, MockWETH} from "../src/MockTokens.sol";
import {MockDEX} from "../src/MockDEX.sol";
import {AgentRegistry, Intent, Policy} from "../src/AgentRegistry.sol";
import {IntentWallet} from "../src/IntentWallet.sol";

/// @notice Validates all 30 shared vectors in shared/golden_vectors.json against real IntentWallet logic.
contract GoldenVectorsTest is Test {
    using stdJson for string;

    uint256 constant OWNER_PK = 0xA11CE;
    uint256 constant AGENT_PK = 0xA6E17;

    address owner;
    address realAgent;
    string json;

    address constant V_USDC = 0x0000000000000000000000000000000000001001;
    address constant V_WETH = 0x0000000000000000000000000000000000001002;
    address constant V_HONEY = 0x0000000000000000000000000000000000001003;
    address constant V_DEX = 0x0000000000000000000000000000000000002001;

    struct VectorCtx {
        uint256 nowTs;
        uint256 agentStatus;
        bool delActive;
        bool delRevoked;
        uint64 delExpiry;
        bytes32 delPolicyHash;
        bytes32 regConfigHash;
        uint256 dailySpent;
        uint256[] usedNonces;
    }

    function setUp() public {
        owner = vm.addr(OWNER_PK);
        realAgent = vm.addr(AGENT_PK);
        json = vm.readFile("../shared/golden_vectors.json");
    }

    function _bytes4ForError(string memory err) internal pure returns (bytes4) {
        bytes32 h = keccak256(bytes(err));
        if (h == keccak256("INVALID_ACTION")) return IntentWallet.INVALID_ACTION.selector;
        if (h == keccak256("INTENT_EXPIRED")) return IntentWallet.INTENT_EXPIRED.selector;
        if (h == keccak256("DIGEST_ALREADY_USED")) return IntentWallet.DIGEST_ALREADY_USED.selector;
        if (h == keccak256("NONCE_ALREADY_USED")) return IntentWallet.NONCE_ALREADY_USED.selector;
        if (h == keccak256("POLICY_HASH_MISMATCH")) return IntentWallet.POLICY_HASH_MISMATCH.selector;
        if (h == keccak256("EXPIRED_POLICY")) return IntentWallet.EXPIRED_POLICY.selector;
        if (h == keccak256("TOKEN_LIST_TOO_LONG")) return IntentWallet.TOKEN_LIST_TOO_LONG.selector;
        if (h == keccak256("TARGET_NOT_ALLOWED")) return IntentWallet.TARGET_NOT_ALLOWED.selector;
        if (h == keccak256("AGENT_SUSPENDED")) return IntentWallet.AGENT_SUSPENDED.selector;
        if (h == keccak256("AGENT_PAUSED")) return IntentWallet.AGENT_PAUSED.selector;
        if (h == keccak256("NO_ACTIVE_DELEGATION")) return IntentWallet.NO_ACTIVE_DELEGATION.selector;
        if (h == keccak256("DELEGATION_REVOKED")) return IntentWallet.DELEGATION_REVOKED.selector;
        if (h == keccak256("DELEGATION_EXPIRED")) return IntentWallet.DELEGATION_EXPIRED.selector;
        if (h == keccak256("DELEGATION_POLICY_MISMATCH")) return IntentWallet.DELEGATION_POLICY_MISMATCH.selector;
        if (h == keccak256("CONFIG_HASH_MISMATCH")) return IntentWallet.CONFIG_HASH_MISMATCH.selector;
        if (h == keccak256("TOKEN_NOT_ALLOWED")) return IntentWallet.TOKEN_NOT_ALLOWED.selector;
        if (h == keccak256("OVER_PER_TX_CAP")) return IntentWallet.OVER_PER_TX_CAP.selector;
        if (h == keccak256("OVER_DAILY_CAP")) return IntentWallet.OVER_DAILY_CAP.selector;
        revert(string.concat("Unknown error code in vector: ", err));
    }

    function _loadPolicy(string memory prefix) internal view returns (Policy memory) {
        return Policy({
            allowedTokensIn: json.readAddressArray(string.concat(prefix, ".policy.allowedTokensIn")),
            allowedTokensOut: json.readAddressArray(string.concat(prefix, ".policy.allowedTokensOut")),
            allowedTarget: json.readAddress(string.concat(prefix, ".policy.allowedTarget")),
            maxPerTx: json.readUint(string.concat(prefix, ".policy.maxPerTx")),
            maxPerDay: json.readUint(string.concat(prefix, ".policy.maxPerDay")),
            expiry: uint64(json.readUint(string.concat(prefix, ".policy.expiry")))
        });
    }

    function _loadIntent(string memory prefix) internal view returns (Intent memory) {
        return Intent({
            agent: realAgent,
            policyHash: json.readBytes32(string.concat(prefix, ".intent.policyHash")),
            configHash: json.readBytes32(string.concat(prefix, ".intent.configHash")),
            action: uint8(json.readUint(string.concat(prefix, ".intent.action"))),
            tokenIn: json.readAddress(string.concat(prefix, ".intent.tokenIn")),
            tokenOut: json.readAddress(string.concat(prefix, ".intent.tokenOut")),
            amountIn: json.readUint(string.concat(prefix, ".intent.amountIn")),
            minAmountOut: json.readUint(string.concat(prefix, ".intent.minAmountOut")),
            nonce: json.readUint(string.concat(prefix, ".intent.nonce")),
            deadline: json.readUint(string.concat(prefix, ".intent.deadline"))
        });
    }

    function _loadCtx(string memory prefix) internal view returns (VectorCtx memory) {
        return VectorCtx({
            nowTs: json.readUint(string.concat(prefix, ".ctx.now")),
            agentStatus: json.readUint(string.concat(prefix, ".ctx.agentStatus")),
            delActive: json.readBool(string.concat(prefix, ".ctx.delegationActive")),
            delRevoked: json.readBool(string.concat(prefix, ".ctx.delegationRevoked")),
            delExpiry: uint64(json.readUint(string.concat(prefix, ".ctx.delegationExpiry"))),
            delPolicyHash: json.readBytes32(string.concat(prefix, ".ctx.delegationPolicyHash")),
            regConfigHash: json.readBytes32(string.concat(prefix, ".ctx.registeredConfigHash")),
            dailySpent: json.readUint(string.concat(prefix, ".ctx.dailySpent")),
            usedNonces: json.readUintArray(string.concat(prefix, ".ctx.usedNonces"))
        });
    }

    function _setupDelegationAndState(
        AgentRegistry reg,
        IntentWallet w,
        VectorCtx memory ctx
    ) internal {
        bytes32 didHash = keccak256("did:soul:agent:golden");
        bytes32 vcHash = keccak256("vc:golden");

        vm.prank(owner);
        bytes32 delId = reg.delegate(
            realAgent,
            didHash,
            ctx.delPolicyHash,
            vcHash,
            ctx.regConfigHash,
            uint64(ctx.nowTs + 30 days)
        );

        if (!ctx.delActive) {
            vm.prank(owner);
            reg.revokeDelegation(delId);
        } else if (ctx.delRevoked || ctx.delExpiry < ctx.nowTs) {
            vm.mockCall(
                address(reg),
                abi.encodeWithSelector(reg.getActiveDelegation.selector, owner, realAgent),
                abi.encode(
                    delId,
                    AgentRegistry.Delegation({
                        owner: owner,
                        agent: realAgent,
                        agentDidHash: didHash,
                        policyHash: ctx.delPolicyHash,
                        credentialHash: vcHash,
                        configHash: ctx.regConfigHash,
                        expiry: ctx.delExpiry,
                        revoked: ctx.delRevoked
                    })
                )
            );
        }

        if (ctx.agentStatus != 0) {
            vm.mockCall(
                address(reg),
                abi.encodeWithSelector(reg.status.selector, realAgent),
                abi.encode(AgentRegistry.AgentStatus(ctx.agentStatus))
            );
        }

        // IntentWallet exact storage layout (verified via forge inspect):
        // slot 0..1 = EIP712 fallbacks, 2 = ReentrancyGuard._status, 3 = Ownable._owner,
        // slot 4 = usedDigests, slot 5 = usedNonces, slot 6 = dailySpent.
        for (uint256 n = 0; n < ctx.usedNonces.length; n++) {
            vm.store(address(w), keccak256(abi.encode(ctx.usedNonces[n], uint256(5))), bytes32(uint256(1)));
        }
        if (ctx.dailySpent > 0) {
            uint256 today = ctx.nowTs / 1 days;
            vm.store(address(w), keccak256(abi.encode(today, uint256(6))), bytes32(ctx.dailySpent));
        }
    }

    function _runVector(uint256 idx) internal {
        string memory prefix = string.concat("[", vm.toString(idx), "]");
        string memory name = json.readString(string.concat(prefix, ".name"));
        bool expectedAllowed = json.readBool(string.concat(prefix, ".expectedAllowed"));
        string memory expectedError = json.readString(string.concat(prefix, ".expectedError"));

        Policy memory p = _loadPolicy(prefix);
        bytes32 originalPolicyHash = keccak256(abi.encode(p));
        Intent memory i = _loadIntent(prefix);
        VectorCtx memory ctx = _loadCtx(prefix);

        vm.warp(ctx.nowTs);

        MockUSDC usdc = new MockUSDC(owner);
        MockWETH weth = new MockWETH(owner);
        MockDEX dex = new MockDEX(owner, address(usdc), address(weth), V_HONEY);
        AgentRegistry reg = new AgentRegistry(owner, address(dex));
        IntentWallet w = new IntentWallet(owner, address(reg), address(dex));

        // Remap placeholder addresses to deployed mocks
        for (uint256 t = 0; t < p.allowedTokensIn.length; t++) {
            if (p.allowedTokensIn[t] == V_USDC) p.allowedTokensIn[t] = address(usdc);
            else if (p.allowedTokensIn[t] == V_WETH) p.allowedTokensIn[t] = address(weth);
        }
        for (uint256 t = 0; t < p.allowedTokensOut.length; t++) {
            if (p.allowedTokensOut[t] == V_USDC) p.allowedTokensOut[t] = address(usdc);
            else if (p.allowedTokensOut[t] == V_WETH) p.allowedTokensOut[t] = address(weth);
        }
        if (p.allowedTarget == V_DEX) p.allowedTarget = address(dex);

        if (i.tokenIn == V_USDC) i.tokenIn = address(usdc);
        else if (i.tokenIn == V_WETH) i.tokenIn = address(weth);
        if (i.tokenOut == V_USDC) i.tokenOut = address(usdc);
        else if (i.tokenOut == V_WETH) i.tokenOut = address(weth);

        bytes32 remappedHash = keccak256(abi.encode(p));
        if (i.policyHash == originalPolicyHash) i.policyHash = remappedHash;
        if (ctx.delPolicyHash == originalPolicyHash) ctx.delPolicyHash = remappedHash;

        // Mock swap & approvals so multi-token golden vectors run cleanly without deploying 5 ERC20s
        vm.mockCall(address(dex), abi.encodeWithSelector(MockDEX.swapExactIn.selector), abi.encode(i.minAmountOut));
        vm.mockCall(i.tokenIn, abi.encodeWithSelector(usdc.approve.selector), abi.encode(true));

        _setupDelegationAndState(reg, w, ctx);

        (uint8 uv, bytes32 ur, bytes32 us) = vm.sign(OWNER_PK, w.intentDigest(i));
        bytes memory userSig = abi.encodePacked(ur, us, uv);
        (uint8 av, bytes32 ar, bytes32 as_) = vm.sign(AGENT_PK, reg.agentIntentDigest(i));
        bytes memory agentSig = abi.encodePacked(ar, as_, av);

        if (expectedAllowed) {
            w.executeIntent(i, p, userSig, agentSig);
        } else {
            (bool ok, bytes memory ret) = address(w).call(
                abi.encodeWithSelector(IntentWallet.executeIntent.selector, i, p, userSig, agentSig)
            );
            assertFalse(ok, string.concat("Vector should revert: ", name));
            assertGt(ret.length, 3, string.concat("Empty revert data for: ", name));
            bytes4 actualSelector;
            assembly ("memory-safe") {
                actualSelector := mload(add(ret, 32))
            }
            assertEq(
                actualSelector,
                _bytes4ForError(expectedError),
                string.concat("Selector mismatch for #", vm.toString(idx + 1), " (", name, ") expected ", expectedError)
            );
        }
    }

    function test_GoldenVectors_Batch1_01to10() public {
        for (uint256 idx = 0; idx < 10; idx++) {
            _runVector(idx);
        }
    }

    function test_GoldenVectors_Batch2_11to20() public {
        for (uint256 idx = 10; idx < 20; idx++) {
            _runVector(idx);
        }
    }

    function test_GoldenVectors_Batch3_21to30() public {
        for (uint256 idx = 20; idx < 30; idx++) {
            _runVector(idx);
        }
    }
}

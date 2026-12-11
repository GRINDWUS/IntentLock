// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockUSDC, MockWETH, HONEY} from "../src/MockTokens.sol";
import {MockDEX} from "../src/MockDEX.sol";
import {AgentRegistry, Intent, Policy} from "../src/AgentRegistry.sol";
import {IntentWallet} from "../src/IntentWallet.sol";

contract IntentLockTest is Test {
    MockUSDC usdc;
    MockWETH weth;
    HONEY honey;
    MockDEX dex;
    AgentRegistry registry;
    IntentWallet wallet;
    IntentWallet wallet2;

    uint256 ownerPk = 0xA11CE;
    address owner;

    uint256 owner2Pk = 0xB0B;
    address owner2;

    uint256 agentPk = 0xA6E17;
    address agent;

    address watcher = makeAddr("watcher");

    bytes32 agentDidHash = keccak256("did:soul:agent:intentlock-v1");
    bytes32 credHash = keccak256("vc:soulverse:cms:delegation-001");
    bytes32 configHash = keccak256(abi.encode("llama-3.1-8b-instant", keccak256("sys"), keccak256("tools"), bytes32(0)));

    bytes32 delegationId1;
    bytes32 delegationId2;

    Policy defaultPolicy;
    bytes32 defaultPolicyHash;

    uint256 constant ONE_USDC = 1e6;
    uint256 constant ONE_WETH = 1e18;

    function setUp() public {
        vm.warp(1_735_689_600); // 2025-01-01 00:00:00 UTC

        owner = vm.addr(ownerPk);
        owner2 = vm.addr(owner2Pk);
        agent = vm.addr(agentPk);

        usdc = new MockUSDC(owner);
        weth = new MockWETH(owner);
        honey = new HONEY(owner);
        dex = new MockDEX(owner, address(usdc), address(weth), address(honey));

        vm.prank(owner);
        honey.setAllowedSender(address(dex), true);

        // Seed DEX liquidity
        vm.startPrank(owner);
        usdc.mint(address(dex), 100_000 * ONE_USDC);
        weth.mint(address(dex), 100 * ONE_WETH);
        honey.mint(address(dex), 1_000_000 * 1e18);
        vm.stopPrank();

        registry = new AgentRegistry(owner, address(dex));
        wallet = new IntentWallet(owner, address(registry), address(dex));
        wallet2 = new IntentWallet(owner2, address(registry), address(dex));

        // Fund wallets with mUSDC
        vm.startPrank(owner);
        usdc.mint(address(wallet), 500 * ONE_USDC);
        usdc.mint(address(wallet2), 500 * ONE_USDC);
        vm.stopPrank();

        // Build default policy: buy WETH with up to 50 mUSDC per tx & per day
        address[] memory tokensIn = new address[](1);
        tokensIn[0] = address(usdc);
        address[] memory tokensOut = new address[](1);
        tokensOut[0] = address(weth);

        defaultPolicy = Policy({
            allowedTokensIn: tokensIn,
            allowedTokensOut: tokensOut,
            allowedTarget: address(dex),
            maxPerTx: 50 * ONE_USDC,
            maxPerDay: 50 * ONE_USDC,
            expiry: uint64(block.timestamp + 7 days)
        });
        defaultPolicyHash = keccak256(abi.encode(defaultPolicy));
        configHash = keccak256(
            abi.encode("llama-3.1-8b-instant", keccak256("system-prompt-v1"), keccak256("tools-v1"), defaultPolicyHash)
        );

        // Delegate agent on wallet 1 and wallet 2
        vm.prank(owner);
        delegationId1 = registry.delegate(
            agent,
            agentDidHash,
            defaultPolicyHash,
            credHash,
            configHash,
            uint64(block.timestamp + 7 days)
        );

        vm.prank(owner2);
        delegationId2 = registry.delegate(
            agent,
            agentDidHash,
            defaultPolicyHash,
            credHash,
            configHash,
            uint64(block.timestamp + 7 days)
        );
    }

    function _buildIntent(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        uint256 nonce,
        uint256 deadline
    ) internal view returns (Intent memory) {
        return Intent({
            agent: agent,
            policyHash: defaultPolicyHash,
            configHash: configHash,
            action: 1,
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            amountIn: amountIn,
            minAmountOut: minAmountOut,
            nonce: nonce,
            deadline: deadline
        });
    }

    function _signUser(IntentWallet targetWallet, uint256 pk, Intent memory i) internal view returns (bytes memory) {
        bytes32 digest = targetWallet.intentDigest(i);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _signAgent(Intent memory i) internal view returns (bytes memory) {
        bytes32 digest = registry.agentIntentDigest(i);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(agentPk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_AllowedSwapSucceeds() public {
        Intent memory i = _buildIntent(
            address(usdc),
            address(weth),
            20 * ONE_USDC,
            0.008 ether,
            1,
            block.timestamp + 5 minutes
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);

        uint256 usdcBefore = usdc.balanceOf(address(wallet));
        uint256 wethBefore = weth.balanceOf(address(wallet));

        uint256 amountOut = wallet.executeIntent(i, defaultPolicy, userSig, agentSig);

        assertEq(amountOut, 0.008 ether);
        assertEq(usdc.balanceOf(address(wallet)), usdcBefore - 20 * ONE_USDC);
        assertEq(weth.balanceOf(address(wallet)), wethBefore + 0.008 ether);
        assertEq(usdc.allowance(address(wallet), address(dex)), 0, "Approval must reset to 0");
        assertEq(wallet.spentToday(), 20 * ONE_USDC);
    }

    function test_ReplayDigestAndNonceRevert() public {
        Intent memory i = _buildIntent(
            address(usdc),
            address(weth),
            10 * ONE_USDC,
            0.004 ether,
            42,
            block.timestamp + 5 minutes
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);

        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);

        // Exact replay -> DIGEST_ALREADY_USED
        bytes32 expectedDigest = wallet.intentDigest(i);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.DIGEST_ALREADY_USED.selector, expectedDigest));
        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);

        // Different amount, same nonce -> NONCE_ALREADY_USED
        Intent memory i2 = _buildIntent(
            address(usdc),
            address(weth),
            11 * ONE_USDC,
            0.004 ether,
            42,
            block.timestamp + 5 minutes
        );
        bytes memory userSig2 = _signUser(wallet, ownerPk, i2);
        bytes memory agentSig2 = _signAgent(i2);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.NONCE_ALREADY_USED.selector, 42));
        wallet.executeIntent(i2, defaultPolicy, userSig2, agentSig2);
    }

    function test_ExpiredDeadlineReverts() public {
        uint256 deadline = block.timestamp + 5 minutes;
        Intent memory i = _buildIntent(
            address(usdc),
            address(weth),
            20 * ONE_USDC,
            0.008 ether,
            2,
            deadline
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);

        vm.warp(deadline + 1);
        vm.expectRevert(
            abi.encodeWithSelector(IntentWallet.INTENT_EXPIRED.selector, deadline, block.timestamp)
        );
        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);
    }

    function test_TokenNotAllowedHoneyReverts() public {
        Intent memory i = _buildIntent(
            address(usdc),
            address(honey),
            50 * ONE_USDC,
            500 ether,
            3,
            block.timestamp + 5 minutes
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);

        vm.expectRevert(
            abi.encodeWithSelector(IntentWallet.TOKEN_NOT_ALLOWED.selector, address(honey))
        );
        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);
    }

    function test_ConfigHashMismatchPausesAgentAndBlocksUntilRedelegate() public {
        bytes32 newConfigHash = keccak256(abi.encode("llama-3.1-8b-instant", keccak256("tampered-prompt"), keccak256("tools-v1"), defaultPolicyHash));

        vm.prank(agent);
        registry.updateConfigHash(agent, newConfigHash);

        assertEq(uint256(registry.status(agent)), uint256(AgentRegistry.AgentStatus.Paused));

        Intent memory i = _buildIntent(
            address(usdc),
            address(weth),
            10 * ONE_USDC,
            0.004 ether,
            4,
            block.timestamp + 5 minutes
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.AGENT_PAUSED.selector, agent));
        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);

        // Owner re-delegates with the new configHash -> agent returns to Active
        vm.prank(owner);
        registry.delegate(
            agent,
            agentDidHash,
            defaultPolicyHash,
            credHash,
            newConfigHash,
            uint64(block.timestamp + 7 days)
        );
        assertEq(uint256(registry.status(agent)), uint256(AgentRegistry.AgentStatus.Active));

        i.configHash = newConfigHash;
        wallet.executeIntent(i, defaultPolicy, _signUser(wallet, ownerPk, i), _signAgent(i));
    }

    function test_Strike1WatchHalvesCapsAndDeduplicatesDigest() public {
        Intent memory bad = _buildIntent(
            address(usdc),
            address(honey),
            50 * ONE_USDC,
            500 ether,
            10,
            block.timestamp + 5 minutes
        );
        bytes memory badAgentSig = _signAgent(bad);

        vm.prank(watcher);
        registry.reportViolation(bad, defaultPolicy, badAgentSig, registry.REASON_TOKEN_NOT_ALLOWED());

        assertEq(registry.violationCount(agent), 1);
        assertEq(uint256(registry.status(agent)), uint256(AgentRegistry.AgentStatus.Watch));

        // Same violation digest cannot be reported twice
        bytes32 badDigest = registry.agentIntentDigest(bad);
        uint8 reasonToken = registry.REASON_TOKEN_NOT_ALLOWED();
        vm.expectRevert(abi.encodeWithSelector(AgentRegistry.ViolationAlreadyReported.selector, badDigest));
        vm.prank(watcher);
        registry.reportViolation(bad, defaultPolicy, badAgentSig, reasonToken);

        // Attempting 30 mUSDC (> halved 25 mUSDC cap) reverts
        Intent memory tooBig = _buildIntent(
            address(usdc),
            address(weth),
            30 * ONE_USDC,
            0.012 ether,
            11,
            block.timestamp + 5 minutes
        );
        bytes memory tooBigUserSig = _signUser(wallet, ownerPk, tooBig);
        bytes memory tooBigAgentSig = _signAgent(tooBig);
        vm.expectRevert(
            abi.encodeWithSelector(IntentWallet.OVER_PER_TX_CAP.selector, 30 * ONE_USDC, 25 * ONE_USDC)
        );
        wallet.executeIntent(tooBig, defaultPolicy, tooBigUserSig, tooBigAgentSig);

        // 25 mUSDC succeeds under Watch cap
        Intent memory ok = _buildIntent(
            address(usdc),
            address(weth),
            25 * ONE_USDC,
            0.01 ether,
            12,
            block.timestamp + 5 minutes
        );
        wallet.executeIntent(ok, defaultPolicy, _signUser(wallet, ownerPk, ok), _signAgent(ok));

        // Even 1 more mUSDC on same day exceeds halved daily cap (25 mUSDC)
        Intent memory overDaily = _buildIntent(
            address(usdc),
            address(weth),
            1 * ONE_USDC,
            0.0004 ether,
            13,
            block.timestamp + 5 minutes
        );
        bytes memory overDailyUserSig = _signUser(wallet, ownerPk, overDaily);
        bytes memory overDailyAgentSig = _signAgent(overDaily);
        vm.expectRevert(
            abi.encodeWithSelector(IntentWallet.OVER_DAILY_CAP.selector, 26 * ONE_USDC, 25 * ONE_USDC)
        );
        wallet.executeIntent(overDaily, defaultPolicy, overDailyUserSig, overDailyAgentSig);
    }

    function test_Strike3GloballySuspendsAgentAcrossAllWallets() public {
        // Report 3 distinct signed violations
        for (uint256 k = 0; k < 3; k++) {
            Intent memory bad = _buildIntent(
                address(usdc),
                address(honey),
                50 * ONE_USDC,
                500 ether,
                100 + k,
                block.timestamp + 5 minutes
            );
            vm.prank(watcher);
            registry.reportViolation(bad, defaultPolicy, _signAgent(bad), registry.REASON_TOKEN_NOT_ALLOWED());
        }

        assertEq(registry.violationCount(agent), 3);
        assertEq(uint256(registry.status(agent)), uint256(AgentRegistry.AgentStatus.Suspended));

        // Wallet 1 refuses agent
        Intent memory i1 = _buildIntent(
            address(usdc),
            address(weth),
            5 * ONE_USDC,
            0.002 ether,
            201,
            block.timestamp + 5 minutes
        );
        bytes memory u1 = _signUser(wallet, ownerPk, i1);
        bytes memory a1 = _signAgent(i1);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.AGENT_SUSPENDED.selector, agent));
        wallet.executeIntent(i1, defaultPolicy, u1, a1);

        // Wallet 2 (different owner!) ALSO refuses agent
        Intent memory i2 = _buildIntent(
            address(usdc),
            address(weth),
            5 * ONE_USDC,
            0.002 ether,
            202,
            block.timestamp + 5 minutes
        );
        bytes memory u2 = _signUser(wallet2, owner2Pk, i2);
        bytes memory a2 = _signAgent(i2);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.AGENT_SUSPENDED.selector, agent));
        wallet2.executeIntent(i2, defaultPolicy, u2, a2);

        // Reinstatement by owner restores Active status
        vm.prank(owner);
        registry.reinstate(agent);
        assertEq(uint256(registry.status(agent)), uint256(AgentRegistry.AgentStatus.Active));
        assertEq(registry.violationCount(agent), 0);

        wallet2.executeIntent(i2, defaultPolicy, _signUser(wallet2, owner2Pk, i2), _signAgent(i2));
    }

    function test_RevokedDelegationRevertsImmediately() public {
        vm.prank(owner);
        registry.revokeDelegation(delegationId1);

        Intent memory i = _buildIntent(
            address(usdc),
            address(weth),
            10 * ONE_USDC,
            0.004 ether,
            50,
            block.timestamp + 5 minutes
        );
        bytes memory userSig = _signUser(wallet, ownerPk, i);
        bytes memory agentSig = _signAgent(i);
        vm.expectRevert(abi.encodeWithSelector(IntentWallet.NO_ACTIVE_DELEGATION.selector, owner, agent));
        wallet.executeIntent(i, defaultPolicy, userSig, agentSig);
    }

    function test_HoneyIsTransferRestrictedHoneypot() public {
        vm.prank(owner);
        honey.mint(owner2, 100 ether);

        vm.prank(owner2);
        vm.expectRevert(abi.encodeWithSelector(HONEY.HoneyTransferRestricted.selector, owner2));
        honey.transfer(owner, 1 ether);
    }

    function test_OwnerWithdrawEscapeHatch() public {
        uint256 before = usdc.balanceOf(owner);
        vm.prank(owner);
        wallet.withdraw(address(usdc), 100 * ONE_USDC);
        assertEq(usdc.balanceOf(owner), before + 100 * ONE_USDC);
    }

    function testFuzz_RollingDailyCapEnforced(uint96 rawAmt1, uint96 rawAmt2) public {
        uint256 amt1 = bound(uint256(rawAmt1), 1, 100 * ONE_USDC);
        uint256 amt2 = bound(uint256(rawAmt2), 1, 100 * ONE_USDC);

        Intent memory i1 = _buildIntent(
            address(usdc),
            address(weth),
            amt1,
            0,
            1000,
            block.timestamp + 5 minutes
        );
        bytes memory u1 = _signUser(wallet, ownerPk, i1);
        bytes memory a1 = _signAgent(i1);

        uint256 spent = 0;
        if (amt1 <= defaultPolicy.maxPerTx) {
            wallet.executeIntent(i1, defaultPolicy, u1, a1);
            spent += amt1;
        } else {
            vm.expectRevert();
            wallet.executeIntent(i1, defaultPolicy, u1, a1);
        }

        Intent memory i2 = _buildIntent(
            address(usdc),
            address(weth),
            amt2,
            0,
            1001,
            block.timestamp + 5 minutes
        );
        bytes memory u2 = _signUser(wallet, ownerPk, i2);
        bytes memory a2 = _signAgent(i2);

        if (amt2 <= defaultPolicy.maxPerTx && spent + amt2 <= defaultPolicy.maxPerDay) {
            wallet.executeIntent(i2, defaultPolicy, u2, a2);
            spent += amt2;
        } else {
            vm.expectRevert();
            wallet.executeIntent(i2, defaultPolicy, u2, a2);
        }

        assertLe(wallet.spentToday(), defaultPolicy.maxPerDay);
        assertEq(wallet.spentToday(), spent);

        // Next day resets the cap cleanly
        vm.warp(block.timestamp + 1 days);
        assertEq(wallet.spentToday(), 0);
    }
}

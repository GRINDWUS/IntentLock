// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {MockUSDC, MockWETH, HONEY} from "../src/MockTokens.sol";
import {MockDEX} from "../src/MockDEX.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {IntentWallet} from "../src/IntentWallet.sol";

/// @notice Deploys the complete IntentLock prototype suite to local Anvil or Base Sepolia.
/// @dev Reads DEPLOYER_PRIVATE_KEY, OPTIONAL AGENT_ADDRESS, OPTIONAL OWNER2_ADDRESS from env.
contract DeployIntentLock is Script {
    function run() external {
        // Default Anvil account #0 private key if not provided
        uint256 deployerPk = vm.envOr(
            "DEPLOYER_PRIVATE_KEY",
            uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80)
        );
        address deployer = vm.addr(deployerPk);
        // Default Anvil account #1 as secondary wallet owner (to show global Suspended blocking)
        address owner2 = vm.envOr("OWNER2_ADDRESS", address(0x70997970C51812dc3A010C7d01b50e0d17dc79C8));
        // Default Anvil account #2 as demo agent attribution address
        address agent = vm.envOr("AGENT_ADDRESS", address(0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC));

        vm.startBroadcast(deployerPk);

        MockUSDC usdc = new MockUSDC(deployer);
        MockWETH weth = new MockWETH(deployer);
        HONEY honey = new HONEY(deployer);

        MockDEX dex = new MockDEX(deployer, address(usdc), address(weth), address(honey));
        honey.setAllowedSender(address(dex), true);

        // Seed synthetic liquidity on MockDEX
        usdc.mint(address(dex), 1_000_000 * 1e6);
        weth.mint(address(dex), 500 * 1e18);
        honey.mint(address(dex), 10_000_000 * 1e18);

        AgentRegistry registry = new AgentRegistry(deployer, address(dex));
        IntentWallet wallet = new IntentWallet(deployer, address(registry), address(dex));
        IntentWallet wallet2 = new IntentWallet(owner2, address(registry), address(dex));

        // Seed demo balances in wallets
        usdc.mint(address(wallet), 500 * 1e6);
        usdc.mint(address(wallet2), 500 * 1e6);
        usdc.mint(deployer, 500 * 1e6);

        vm.stopBroadcast();

        console2.log("=== IntentLock Deployment Complete ===");
        console2.log("Chain ID:        ", block.chainid);
        console2.log("Deployer/Owner1: ", deployer);
        console2.log("Owner2:          ", owner2);
        console2.log("Agent:           ", agent);
        console2.log("MockUSDC:        ", address(usdc));
        console2.log("MockWETH:        ", address(weth));
        console2.log("HONEY:           ", address(honey));
        console2.log("MockDEX:         ", address(dex));
        console2.log("AgentRegistry:   ", address(registry));
        console2.log("IntentWallet:    ", address(wallet));
        console2.log("IntentWallet2:   ", address(wallet2));
    }
}


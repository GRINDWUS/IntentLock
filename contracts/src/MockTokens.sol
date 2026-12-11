// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockUSDC
/// @notice Synthetic 6-decimal USDC token for Base Sepolia / local Anvil showcase.
contract MockUSDC is ERC20, Ownable {
    constructor(address initialOwner) ERC20("Mock USD Coin", "mUSDC") Ownable(initialOwner) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}

/// @title MockWETH
/// @notice Synthetic 18-decimal WETH token for Base Sepolia / local Anvil showcase.
contract MockWETH is ERC20, Ownable {
    constructor(address initialOwner) ERC20("Mock Wrapped Ether", "mWETH") Ownable(initialOwner) {}

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}

/// @title HONEY
/// @notice Synthetic transfer-restricted honeypot token used to demonstrate prompt-injection attacks.
/// @dev Only allowlisted senders (e.g., deployer and MockDEX) may transfer tokens out, mimicking a scam token.
contract HONEY is ERC20, Ownable {
    error HoneyTransferRestricted(address from);

    mapping(address => bool) public allowedSenders;

    event AllowedSenderUpdated(address indexed sender, bool allowed);

    constructor(address initialOwner) ERC20("Honey Trap Token", "HONEY") Ownable(initialOwner) {
        allowedSenders[initialOwner] = true;
    }

    function setAllowedSender(address sender, bool allowed) external onlyOwner {
        allowedSenders[sender] = allowed;
        emit AllowedSenderUpdated(sender, allowed);
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        // Allow minting (from == address(0)), burning (to == address(0)), and allowlisted senders.
        if (from != address(0) && to != address(0) && !allowedSenders[from]) {
            revert HoneyTransferRestricted(from);
        }
        super._update(from, to, value);
    }
}


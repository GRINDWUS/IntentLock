// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title MockDEX
/// @notice Deterministic fixed-rate swap pool for synthetic tokens (no trading or price-prediction logic).
/// @dev Fixed rates:
///      - 2,500 mUSDC (6 dec) = 1 mWETH (18 dec)
///      - 1 mUSDC (6 dec)     = 10 HONEY (18 dec)
contract MockDEX is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error UnsupportedPair(address tokenIn, address tokenOut);
    error ZeroAmount();
    error SlippageExceeded(uint256 amountOut, uint256 minAmountOut);
    error InsufficientLiquidity(address tokenOut, uint256 required, uint256 available);

    address public immutable usdc;
    address public immutable weth;
    address public immutable honey;

    // 2500 mUSDC = 1 mWETH
    uint256 public constant USDC_PER_WETH = 2500;
    // 1 mUSDC = 10 HONEY
    uint256 public constant HONEY_PER_USDC = 10;

    event SwapExecuted(
        address indexed caller,
        address indexed recipient,
        address indexed tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut
    );

    constructor(
        address initialOwner,
        address _usdc,
        address _weth,
        address _honey
    ) Ownable(initialOwner) {
        usdc = _usdc;
        weth = _weth;
        honey = _honey;
    }

    function quoteExactIn(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) public view returns (uint256 amountOut) {
        if (tokenIn == usdc && tokenOut == weth) {
            // amountIn (6 dec) * 1e12 / 2500 -> 18 dec
            amountOut = (amountIn * 1e12) / USDC_PER_WETH;
        } else if (tokenIn == weth && tokenOut == usdc) {
            // amountIn (18 dec) * 2500 / 1e12 -> 6 dec
            amountOut = (amountIn * USDC_PER_WETH) / 1e12;
        } else if (tokenIn == usdc && tokenOut == honey) {
            // amountIn (6 dec) * 10 * 1e12 -> 18 dec
            amountOut = amountIn * HONEY_PER_USDC * 1e12;
        } else {
            revert UnsupportedPair(tokenIn, tokenOut);
        }
    }

    function swapExactIn(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external nonReentrant returns (uint256 amountOut) {
        if (amountIn == 0) revert ZeroAmount();
        amountOut = quoteExactIn(tokenIn, tokenOut, amountIn);
        if (amountOut < minAmountOut) revert SlippageExceeded(amountOut, minAmountOut);

        uint256 available = IERC20(tokenOut).balanceOf(address(this));
        if (available < amountOut) revert InsufficientLiquidity(tokenOut, amountOut, available);

        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        IERC20(tokenOut).safeTransfer(recipient, amountOut);

        emit SwapExecuted(msg.sender, recipient, tokenIn, tokenOut, amountIn, amountOut);
    }

    function rescueToken(address token, uint256 amount, address to) external onlyOwner {
        IERC20(token).safeTransfer(to, amount);
    }
}


export const INTENT_EIP712_TYPES = {
  Intent: [
    { name: "agent", type: "address" },
    { name: "policyHash", type: "bytes32" },
    { name: "configHash", type: "bytes32" },
    { name: "action", type: "uint8" },
    { name: "tokenIn", type: "address" },
    { name: "tokenOut", type: "address" },
    { name: "amountIn", type: "uint256" },
    { name: "minAmountOut", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

export const AGENT_REGISTRY_ABI = [
  {
    type: "function",
    name: "delegate",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "agentDidHash", type: "bytes32" },
      { name: "policyHash", type: "bytes32" },
      { name: "credentialHash", type: "bytes32" },
      { name: "configHash", type: "bytes32" },
      { name: "expiry", type: "uint64" },
    ],
    outputs: [{ name: "delegationId", type: "bytes32" }],
  },
  {
    type: "function",
    name: "revokeDelegation",
    stateMutability: "nonpayable",
    inputs: [{ name: "delegationId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "updateConfigHash",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agent", type: "address" },
      { name: "newConfigHash", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "reinstate",
    stateMutability: "nonpayable",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "status",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "violationCount",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "activeDelegationId",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "agent", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  {
    type: "function",
    name: "registeredConfigHash",
    stateMutability: "view",
    inputs: [{ name: "agent", type: "address" }],
    outputs: [{ name: "", type: "bytes32" }],
  },
] as const;

export const INTENT_WALLET_ABI = [
  {
    type: "function",
    name: "executeIntent",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "i",
        type: "tuple",
        components: [
          { name: "agent", type: "address" },
          { name: "policyHash", type: "bytes32" },
          { name: "configHash", type: "bytes32" },
          { name: "action", type: "uint8" },
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "minAmountOut", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      {
        name: "p",
        type: "tuple",
        components: [
          { name: "allowedTokensIn", type: "address[]" },
          { name: "allowedTokensOut", type: "address[]" },
          { name: "allowedTarget", type: "address" },
          { name: "maxPerTx", type: "uint256" },
          { name: "maxPerDay", type: "uint256" },
          { name: "expiry", type: "uint64" },
        ],
      },
      { name: "userSig", type: "bytes" },
      { name: "agentSig", type: "bytes" },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "spentToday",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

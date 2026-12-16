export const packedUserOpComponents = [
  { name: "sender", type: "address" },
  { name: "nonce", type: "uint256" },
  { name: "initCode", type: "bytes" },
  { name: "callData", type: "bytes" },
  { name: "accountGasLimits", type: "bytes32" },
  { name: "preVerificationGas", type: "uint256" },
  { name: "gasFees", type: "bytes32" },
  { name: "paymasterAndData", type: "bytes" },
  { name: "signature", type: "bytes" },
] as const;

export const accountAbi = [
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "agent",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "allowed",
    stateMutability: "view",
    inputs: [{ name: "recipient", type: "address" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "maxEthPerTx",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "maxEthPerDay",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "dayStart",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "daySpent",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "priceFeed",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "maxOracleDelay",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "getDeposit",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "setLimits",
    stateMutability: "nonpayable",
    inputs: [
      { name: "perTx", type: "uint256" },
      { name: "perDay", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "setMaxOracleDelay",
    stateMutability: "nonpayable",
    inputs: [{ name: "delay", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "setPriceFeed",
    stateMutability: "nonpayable",
    inputs: [{ name: "feed", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "setAllowed",
    stateMutability: "nonpayable",
    inputs: [
      { name: "recipient", type: "address" },
      { name: "isAllowed", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "setAgent",
    stateMutability: "nonpayable",
    inputs: [{ name: "newAgent", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "execute",
    stateMutability: "nonpayable",
    inputs: [
      { name: "target", type: "address" },
      { name: "value", type: "uint256" },
      { name: "data", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "payUsd",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "usdAmount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "event",
    name: "AgentSet",
    inputs: [{ name: "agent", type: "address", indexed: true }],
  },
  {
    type: "event",
    name: "LimitsSet",
    inputs: [
      { name: "maxEthPerTx", type: "uint256", indexed: false },
      { name: "maxEthPerDay", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "AllowedSet",
    inputs: [
      { name: "recipient", type: "address", indexed: true },
      { name: "allowed", type: "bool", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PriceFeedSet",
    inputs: [{ name: "feed", type: "address", indexed: true }],
  },
  {
    type: "event",
    name: "MaxOracleDelaySet",
    inputs: [{ name: "maxOracleDelay", type: "uint256", indexed: false }],
  },
  {
    type: "event",
    name: "UsdPaymentExecuted",
    inputs: [
      { name: "recipient", type: "address", indexed: true },
      { name: "usdAmount", type: "uint256", indexed: false },
      { name: "ethAmount", type: "uint256", indexed: false },
      { name: "feed", type: "address", indexed: true },
      { name: "roundId", type: "uint80", indexed: false },
      { name: "answer", type: "int256", indexed: false },
      { name: "decimals", type: "uint8", indexed: false },
      { name: "updatedAt", type: "uint256", indexed: false },
    ],
  },
  { type: "error", name: "NotOwner", inputs: [{ name: "msgSender", type: "address" }, { name: "owner", type: "address" }] },
  { type: "error", name: "InvalidOwner", inputs: [] },
  { type: "error", name: "UnauthorizedSigner", inputs: [{ name: "signer", type: "address" }] },
  { type: "error", name: "InvalidCallData", inputs: [] },
  { type: "error", name: "CalldataNotEmpty", inputs: [] },
  { type: "error", name: "SelfCall", inputs: [] },
  { type: "error", name: "NotSelf", inputs: [] },
  { type: "error", name: "RecipientNotAllowed", inputs: [{ name: "recipient", type: "address" }] },
  {
    type: "error",
    name: "OverPerTxLimit",
    inputs: [
      { name: "value", type: "uint256" },
      { name: "maxEthPerTx", type: "uint256" },
    ],
  },
  {
    type: "error",
    name: "OverDailyLimit",
    inputs: [
      { name: "value", type: "uint256" },
      { name: "remaining", type: "uint256" },
    ],
  },
  { type: "error", name: "PriceFeedNotSet", inputs: [] },
  { type: "error", name: "InvalidPriceFeed", inputs: [] },
  { type: "error", name: "InvalidUsdAmount", inputs: [] },
  { type: "error", name: "InvalidOracleAnswer", inputs: [{ name: "answer", type: "int256" }] },
  {
    type: "error",
    name: "IncompleteOracleRound",
    inputs: [
      { name: "roundId", type: "uint80" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
  {
    type: "error",
    name: "StaleOraclePrice",
    inputs: [
      { name: "updatedAt", type: "uint256" },
      { name: "maxOracleDelay", type: "uint256" },
    ],
  },
  { type: "error", name: "ZeroEthAmount", inputs: [] },
] as const;

export const entryPointAbi = [
  {
    type: "function",
    name: "getNonce",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address" },
      { name: "key", type: "uint192" },
    ],
    outputs: [{ name: "nonce", type: "uint256" }],
  },
  {
    type: "function",
    name: "getUserOpHash",
    stateMutability: "view",
    inputs: [
      {
        name: "userOp",
        type: "tuple",
        components: packedUserOpComponents,
      },
    ],
    outputs: [{ name: "hash", type: "bytes32" }],
  },
  {
    type: "function",
    name: "handleOps",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "ops",
        type: "tuple[]",
        components: packedUserOpComponents,
      },
      { name: "beneficiary", type: "address" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "event",
    name: "UserOperationEvent",
    inputs: [
      { name: "userOpHash", type: "bytes32", indexed: true },
      { name: "sender", type: "address", indexed: true },
      { name: "paymaster", type: "address", indexed: true },
      { name: "nonce", type: "uint256", indexed: false },
      { name: "success", type: "bool", indexed: false },
      { name: "actualGasCost", type: "uint256", indexed: false },
      { name: "actualGasUsed", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "UserOperationRevertReason",
    inputs: [
      { name: "userOpHash", type: "bytes32", indexed: true },
      { name: "sender", type: "address", indexed: true },
      { name: "nonce", type: "uint256", indexed: false },
      { name: "revertReason", type: "bytes", indexed: false },
    ],
  },
  {
    type: "event",
    name: "BeforeExecution",
    inputs: [],
  },
  {
    type: "error",
    name: "FailedOp",
    inputs: [
      { name: "opIndex", type: "uint256" },
      { name: "reason", type: "string" },
    ],
  },
  {
    type: "error",
    name: "FailedOpWithRevert",
    inputs: [
      { name: "opIndex", type: "uint256" },
      { name: "reason", type: "string" },
      { name: "inner", type: "bytes" },
    ],
  },
] as const;

export const aggregatorAbi = [
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
  {
    type: "function",
    name: "latestRoundData",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "roundId", type: "uint80" },
      { name: "answer", type: "int256" },
      { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
  {
    type: "function",
    name: "getRoundData",
    stateMutability: "view",
    inputs: [{ name: "_roundId", type: "uint80" }],
    outputs: [
      { name: "roundId", type: "uint80" },
      { name: "answer", type: "int256" },
      { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
] as const;

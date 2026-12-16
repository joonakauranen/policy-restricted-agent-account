export const accountAbi = [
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
    name: "payUsd",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "usdAmount", type: "uint256" },
    ],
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
    type: "error",
    name: "RecipientNotAllowed",
    inputs: [{ name: "recipient", type: "address" }],
  },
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
] as const;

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
] as const;

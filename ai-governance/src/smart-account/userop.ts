import { appendFileSync } from "node:fs";
import {
  concatHex,
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  parseAbi,
  decodeErrorResult,
  encodeFunctionData,
  formatEther,
  http,
  pad,
  parseEther,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { accountAbi, entryPointAbi } from "./abi.ts";
import {
  CANONICAL_ENTRY_POINT,
  SEPOLIA_CHAIN_ID,
  type TransferRejectReason,
} from "./types.ts";

export const EXECUTE_USER_OP_SELECTOR = toFunctionSelector(
  "executeUserOp((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes),bytes32)",
);

export const VERIFICATION_GAS_LIMIT = 300_000n;
export const CALL_GAS_LIMIT = 200_000n;
export const USD_CALL_GAS_LIMIT = 400_000n;
export const PRE_VERIFICATION_GAS = 150_000n;

const UINT128_MASK = (1n << 128n) - 1n;
const BUNDLER_USER_AGENT = "restricted-agent-account/0.1";

export type PackedUserOp = {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;
  preVerificationGas: bigint;
  gasFees: Hex;
  paymasterAndData: Hex;
  signature: Hex;
};

export type UnpackedUserOp = {
  sender: Address;
  nonce: Hex;
  callData: Hex;
  callGasLimit: Hex;
  verificationGasLimit: Hex;
  preVerificationGas: Hex;
  maxFeePerGas: Hex;
  maxPriorityFeePerGas: Hex;
  signature: Hex;
  factory?: Address;
  factoryData?: Hex;
};

export type AccountSnapshot = {
  maxEthPerTx: bigint;
  maxEthPerDay: bigint;
  dayStart: bigint;
  daySpent: bigint;
};

export type UserOpReceipt = {
  success: boolean;
  userOpHash: Hex;
  transactionHash?: Hex;
  revertData?: Hex;
};

export type AccountReader = {
  readAllowed(to: Address): Promise<boolean>;
  readSnapshot(): Promise<AccountSnapshot>;
  getNonce(): Promise<bigint>;
  getBaseFee(): Promise<bigint>;
  getUserOpHash(op: PackedUserOp): Promise<Hex>;
  getChainId(): Promise<number>;
};

export type UserOpSubmitter = {
  send(op: PackedUserOp): Promise<UserOpReceipt>;
};

export function ethToWei(amountEth: number): bigint {
  return parseEther(String(amountEth) as `${number}`);
}

export function weiToEthNumber(wei: bigint): number {
  return Number(formatEther(wei));
}

export function packUint128Pair(high: bigint, low: bigint): Hex {
  return concatHex([
    pad(toHex(high), { size: 16 }),
    pad(toHex(low), { size: 16 }),
  ]);
}

export function packAccountGasLimits(
  verificationGasLimit = VERIFICATION_GAS_LIMIT,
  callGasLimit = CALL_GAS_LIMIT,
): Hex {
  return packUint128Pair(verificationGasLimit, callGasLimit);
}

export function packGasFees(
  maxPriorityFeePerGas: bigint,
  maxFeePerGas: bigint,
): Hex {
  return packUint128Pair(maxPriorityFeePerGas, maxFeePerGas);
}

export function sepoliaGasFees(baseFee: bigint): {
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
} {
  const maxPriorityFeePerGas = parseEther("0.000000002"); // 2 gwei
  const suggested = baseFee * 2n + maxPriorityFeePerGas;
  const floor = parseEther("0.00000001"); // 10 gwei
  return {
    maxPriorityFeePerGas,
    maxFeePerGas: suggested < floor ? floor : suggested,
  };
}

export function encodeExecuteUserOpCallData(
  to: Address,
  valueWei: bigint,
): Hex {
  const executeCalldata = encodeFunctionData({
    abi: accountAbi,
    functionName: "execute",
    args: [to, valueWei, "0x"],
  });
  return concatHex([EXECUTE_USER_OP_SELECTOR, executeCalldata]);
}

export function encodePayUsdUserOpCallData(
  account: Address,
  to: Address,
  usdAmount: bigint,
): Hex {
  const payUsdData = encodeFunctionData({
    abi: accountAbi,
    functionName: "payUsd",
    args: [to, usdAmount],
  });
  const executeCalldata = encodeFunctionData({
    abi: accountAbi,
    functionName: "execute",
    args: [account, 0n, payUsdData],
  });
  return concatHex([EXECUTE_USER_OP_SELECTOR, executeCalldata]);
}

export function usdToAmount8dec(amountUsd: number): bigint {
  return BigInt(Math.round(amountUsd * 10 ** 8));
}

export function unpackUserOp(op: PackedUserOp): UnpackedUserOp {
  const limits = BigInt(op.accountGasLimits);
  const fees = BigInt(op.gasFees);
  const unpacked: UnpackedUserOp = {
    sender: op.sender,
    nonce: toHex(op.nonce),
    callData: op.callData,
    callGasLimit: toHex(limits & UINT128_MASK),
    verificationGasLimit: toHex(limits >> 128n),
    preVerificationGas: toHex(op.preVerificationGas),
    maxFeePerGas: toHex(fees & UINT128_MASK),
    maxPriorityFeePerGas: toHex(fees >> 128n),
    signature: op.signature,
  };
  const initCode = op.initCode;
  if (initCode && initCode !== "0x") {
    unpacked.factory = `0x${initCode.slice(2, 42)}` as Address;
    unpacked.factoryData = `0x${initCode.slice(42)}` as Hex;
  }
  return unpacked;
}

export function mapRevertToReason(
  data?: Hex | string | null,
): TransferRejectReason {
  if (!data || data === "0x") {
    return "TX_FAILED";
  }
  const hex = data.startsWith("0x") ? (data as Hex) : undefined;
  if (!hex || hex.length < 10) {
    return "TX_FAILED";
  }
  try {
    const decoded = decodeErrorResult({ abi: accountAbi, data: hex });
    if (decoded.errorName === "RecipientNotAllowed") {
      return "NOT_ALLOWED";
    }
    if (
      decoded.errorName === "OverPerTxLimit" ||
      decoded.errorName === "OverDailyLimit"
    ) {
      return "OVER_LIMIT";
    }
  } catch {
    return "TX_FAILED";
  }
  return "TX_FAILED";
}

export function normalizePrivateKey(raw: string): Hex {
  const trimmed = raw.trim();
  return (trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`) as Hex;
}

export async function signUserOpHash(
  agentPrivateKey: Hex,
  userOpHash: Hex,
): Promise<Hex> {
  const account = privateKeyToAccount(agentPrivateKey);
  return account.sign({ hash: userOpHash });
}

export function buildUnsignedUserOp(params: {
  sender: Address;
  nonce: bigint;
  to: Address;
  valueWei: bigint;
  baseFee: bigint;
  chainId: number;
}): PackedUserOp {
  return buildUnsignedUserOpFromCallData({
    sender: params.sender,
    nonce: params.nonce,
    callData: encodeExecuteUserOpCallData(params.to, params.valueWei),
    baseFee: params.baseFee,
    chainId: params.chainId,
  });
}

export function buildUnsignedPayUsdUserOp(params: {
  sender: Address;
  nonce: bigint;
  to: Address;
  usdAmount: bigint;
  baseFee: bigint;
  chainId: number;
}): PackedUserOp {
  return buildUnsignedUserOpFromCallData({
    sender: params.sender,
    nonce: params.nonce,
    callData: encodePayUsdUserOpCallData(
      params.sender,
      params.to,
      params.usdAmount,
    ),
    baseFee: params.baseFee,
    chainId: params.chainId,
    callGasLimit: USD_CALL_GAS_LIMIT,
  });
}

function buildUnsignedUserOpFromCallData(params: {
  sender: Address;
  nonce: bigint;
  callData: Hex;
  baseFee: bigint;
  chainId: number;
  callGasLimit?: bigint;
}): PackedUserOp {
  const fees =
    params.chainId === 31337
      ? {
          maxPriorityFeePerGas: parseEther("0.000000001"),
          maxFeePerGas: parseEther("0.000000002"),
        }
      : sepoliaGasFees(params.baseFee);

  return {
    sender: params.sender,
    nonce: params.nonce,
    initCode: "0x",
    callData: params.callData,
    accountGasLimits: packAccountGasLimits(
      VERIFICATION_GAS_LIMIT,
      params.callGasLimit ?? CALL_GAS_LIMIT,
    ),
    preVerificationGas: PRE_VERIFICATION_GAS,
    gasFees: packGasFees(fees.maxPriorityFeePerGas, fees.maxFeePerGas),
    paymasterAndData: "0x",
    signature: "0x",
  };
}

type JsonRpcResponse = {
  result?: unknown;
  error?: { message?: string; data?: unknown };
};

async function bundlerRpc(
  url: string,
  method: string,
  params: unknown[],
): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": BUNDLER_USER_AGENT,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const payload = (await response.json()) as JsonRpcResponse;
  if (!response.ok) {
    throw new Error(
      `Bundler HTTP ${response.status}: ${JSON.stringify(payload)}`,
    );
  }
  if (payload.error) {
    throw new Error(JSON.stringify(payload.error));
  }
  return payload.result;
}

function revertDataFromReceipt(
  receipt: Record<string, unknown>,
): Hex | undefined {
  const reason = receipt.reason ?? receipt.revertReason;
  if (typeof reason === "string" && reason.startsWith("0x")) {
    return reason as Hex;
  }
  return undefined;
}

export async function waitForUserOpReceipt(params: {
  bundlerUrl: string;
  userOpHash: Hex;
  timeoutMs?: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<UserOpReceipt> {
  const timeoutMs = params.timeoutMs ?? 180_000;
  const intervalMs = params.intervalMs ?? 3_000;
  const sleep =
    params.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const receipt = (await bundlerRpc(
      params.bundlerUrl,
      "eth_getUserOperationReceipt",
      [params.userOpHash],
    )) as Record<string, unknown> | null;
    if (receipt) {
      const inner =
        (receipt.receipt as Record<string, unknown> | undefined) ?? {};
      const transactionHash =
        (inner.transactionHash as Hex | undefined) ??
        (receipt.transactionHash as Hex | undefined);
      return {
        success: Boolean(receipt.success),
        userOpHash: params.userOpHash,
        transactionHash,
        revertData: revertDataFromReceipt(receipt),
      };
    }
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for receipt ${params.userOpHash}`);
}

export function createViemAccountReader(params: {
  publicClient: PublicClient;
  accountAddress: Address;
  entryPoint?: Address;
}): AccountReader {
  const account = params.accountAddress;
  const entryPoint = (params.entryPoint ?? CANONICAL_ENTRY_POINT) as Address;

  return {
    async readAllowed(to) {
      return params.publicClient.readContract({
        address: account,
        abi: accountAbi,
        functionName: "allowed",
        args: [to],
      });
    },
    async readSnapshot() {
      const [maxEthPerTx, maxEthPerDay, dayStart, daySpent] = await Promise.all(
        [
          params.publicClient.readContract({
            address: account,
            abi: accountAbi,
            functionName: "maxEthPerTx",
          }),
          params.publicClient.readContract({
            address: account,
            abi: accountAbi,
            functionName: "maxEthPerDay",
          }),
          params.publicClient.readContract({
            address: account,
            abi: accountAbi,
            functionName: "dayStart",
          }),
          params.publicClient.readContract({
            address: account,
            abi: accountAbi,
            functionName: "daySpent",
          }),
        ],
      );
      return { maxEthPerTx, maxEthPerDay, dayStart, daySpent };
    },
    async getNonce() {
      return params.publicClient.readContract({
        address: entryPoint,
        abi: entryPointAbi,
        functionName: "getNonce",
        args: [account, 0n],
      });
    },
    async getBaseFee() {
      const block = await params.publicClient.getBlock({ blockTag: "latest" });
      return block.baseFeePerGas ?? 0n;
    },
    async getUserOpHash(op) {
      return params.publicClient.readContract({
        address: entryPoint,
        abi: entryPointAbi,
        functionName: "getUserOpHash",
        args: [op],
      });
    },
    async getChainId() {
      return params.publicClient.getChainId();
    },
  };
}

// Optional evidence log (EVAL_EVIDENCE_FILE) and direct handleOps fallback
// (EVAL_DIRECT_HANDLEOPS=1 + EVAL_BENEFICIARY). Both are off unless configured.
const EVAL_LOG = process.env.EVAL_EVIDENCE_FILE;
function evalLog(entry: Record<string, unknown>): void {
  if (!EVAL_LOG) return;
  appendFileSync(
    EVAL_LOG,
    JSON.stringify({ at: new Date().toISOString(), ...entry }, (_, v) =>
      typeof v === "bigint" ? v.toString() : v,
    ) + "\n",
  );
}
const epEventsAbi = parseAbi([
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
  "event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)",
  "function handleOps((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)[] ops, address beneficiary)",
]);
type DirectConfig = {
  rpcUrl: string;
  agentPrivateKey: Hex;
  beneficiary: Address;
};

async function sendHandleOpsDirect(
  cfg: DirectConfig,
  entryPoint: Address,
  op: PackedUserOp,
): Promise<UserOpReceipt> {
  const account = privateKeyToAccount(cfg.agentPrivateKey);
  const wallet = createWalletClient({
    account,
    chain: sepolia,
    transport: http(cfg.rpcUrl),
  });
  const pub = createPublicRpcClient(cfg.rpcUrl);
  const tuple = [
    op.sender,
    op.nonce,
    op.initCode,
    op.callData,
    op.accountGasLimits,
    op.preVerificationGas,
    op.gasFees,
    op.paymasterAndData,
    op.signature,
  ] as const;
  const txHash = await wallet.writeContract({
    address: entryPoint,
    abi: epEventsAbi,
    functionName: "handleOps",
    args: [[tuple], cfg.beneficiary],
    gas: 1_000_000n, // fixed, no estimation
    maxFeePerGas: parseEther("0.000000003"), // 3 gwei
    maxPriorityFeePerGas: parseEther("0.000000002"), // 2 gwei
  });
  evalLog({
    step: "handleOps_sent",
    txHash,
    from: account.address,
    beneficiary: cfg.beneficiary,
  });
  const rcpt = await pub.waitForTransactionReceipt({
    hash: txHash,
    timeout: 300_000,
  });
  let success = false,
    userOpHash = "0x" as Hex,
    revertData: Hex | undefined;
  for (const log of rcpt.logs) {
    if (log.address.toLowerCase() !== entryPoint.toLowerCase()) continue;
    try {
      const d = decodeEventLog({
        abi: epEventsAbi,
        data: log.data,
        topics: log.topics,
      });
      if (d.eventName === "UserOperationEvent") {
        success = d.args.success;
        userOpHash = d.args.userOpHash;
      }
      if (d.eventName === "UserOperationRevertReason")
        revertData = d.args.revertReason;
    } catch {
      /* not an EntryPoint event we track */
    }
  }
  evalLog({
    step: "handleOps_receipt",
    txHash,
    status: rcpt.status,
    blockNumber: rcpt.blockNumber,
    gasUsed: rcpt.gasUsed,
    effectiveGasPrice: rcpt.effectiveGasPrice,
    userOpHash,
    success,
    revertData,
  });
  return { success, userOpHash, transactionHash: txHash, revertData };
}

export function createBundlerSubmitter(params: {
  bundlerUrl: string;
  entryPoint?: Address;
  wait?: typeof waitForUserOpReceipt;
  direct?: DirectConfig;
}): UserOpSubmitter {
  const entryPoint = params.entryPoint ?? CANONICAL_ENTRY_POINT;
  const wait = params.wait ?? waitForUserOpReceipt;

  return {
    async send(op) {
      const unpacked = unpackUserOp(op);
      evalLog({ step: "eth_sendUserOperation", userOp: unpacked, entryPoint });
      let userOpHash: Hex;
      try {
        userOpHash = (await bundlerRpc(
          params.bundlerUrl,
          "eth_sendUserOperation",
          [unpacked, entryPoint],
        )) as Hex;
      } catch (error) {
        // Record the refusal; self-submit only when the direct fallback is configured.
        evalLog({
          step: "bundler_refused",
          error: String(error instanceof Error ? error.message : error),
        });
        if (!params.direct) throw error;
        return sendHandleOpsDirect(params.direct, entryPoint as Address, op);
      }
      evalLog({ step: "bundler_accepted", userOpHash });
      return wait({ bundlerUrl: params.bundlerUrl, userOpHash });
    },
  };
}

export function createPublicRpcClient(rpcUrl: string): PublicClient {
  return createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  });
}

export async function submitAgentTransfer(params: {
  reader: AccountReader;
  submitter: UserOpSubmitter;
  agentPrivateKey: Hex;
  accountAddress: Address;
  to: Address;
  valueWei: bigint;
}): Promise<UserOpReceipt> {
  const [nonce, baseFee, chainId] = await Promise.all([
    params.reader.getNonce(),
    params.reader.getBaseFee(),
    params.reader.getChainId().catch(() => SEPOLIA_CHAIN_ID),
  ]);
  const unsigned = buildUnsignedUserOp({
    sender: params.accountAddress,
    nonce,
    to: params.to,
    valueWei: params.valueWei,
    baseFee,
    chainId,
  });
  const userOpHash = await params.reader.getUserOpHash(unsigned);
  const signature = await signUserOpHash(params.agentPrivateKey, userOpHash);
  evalLog({
    step: "signed",
    userOpHash,
    packedUserOp: { ...unsigned, signature },
  });
  return params.submitter.send({ ...unsigned, signature });
}

export async function submitAgentUsdPayment(params: {
  reader: AccountReader;
  submitter: UserOpSubmitter;
  agentPrivateKey: Hex;
  accountAddress: Address;
  to: Address;
  usdAmount: bigint;
}): Promise<UserOpReceipt> {
  const [nonce, baseFee, chainId] = await Promise.all([
    params.reader.getNonce(),
    params.reader.getBaseFee(),
    params.reader.getChainId().catch(() => SEPOLIA_CHAIN_ID),
  ]);
  const unsigned = buildUnsignedPayUsdUserOp({
    sender: params.accountAddress,
    nonce,
    to: params.to,
    usdAmount: params.usdAmount,
    baseFee,
    chainId,
  });
  const userOpHash = await params.reader.getUserOpHash(unsigned);
  const signature = await signUserOpHash(params.agentPrivateKey, userOpHash);
  return params.submitter.send({ ...unsigned, signature });
}

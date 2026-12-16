import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient,
  decodeErrorResult,
  decodeEventLog,
  decodeFunctionData,
  formatEther,
  http,
  toEventHash,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { sepolia } from "viem/chains";
import { accountAbi, aggregatorAbi, entryPointAbi } from "../src/abi.ts";
import {
  ACCOUNT,
  AGENT,
  ENTRY_POINT,
  FEED,
  FROM_BLOCK,
  OWNER,
  SEPOLIA_CHAIN_ID,
  TO_BLOCK,
} from "../src/constants.ts";

const ROOT = resolve(import.meta.dir, "../..");
const EVAL = resolve(import.meta.dir, "..");
// AUDIT_E8_WEI: expected UsdPaymentExecuted.ethAmount of E8 for the A5 check (thesis run: 561953448546985).
const E8_WEI = BigInt(process.env.AUDIT_E8_WEI ?? "561953448546985");
const SECOND_RPC_DEFAULT = "https://sepolia.gateway.tenderly.co";
const BLOCKSCOUT = "https://eth-sepolia.blockscout.com/api";
const ETHERSCAN = "https://api.etherscan.io/v2/api";
const EXECUTE_USER_OP_SELECTOR = toFunctionSelector(
  "executeUserOp((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes),bytes32)",
);
const USER_OP_EVENT = toEventHash(
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
);
const USER_OP_REVERT = toEventHash(
  "event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)",
);

type Json = Record<string, unknown>;

function loadDotEnv(): void {
  const path = resolve(ROOT, "account/.env");
  try {
    const text = readFileSync(path, "utf8");
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const eq = line.indexOf("=");
      const key = line.slice(0, eq).trim();
      if (!["SEPOLIA_RPC_URL", "ETHERSCAN_API_KEY", "SECOND_RPC_URL"].includes(key)) continue;
      const value = line.slice(eq + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // env file is optional; RPC URL can be supplied in the environment
  }
}

function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

function padTopic(address: Address): Hex {
  return `0x${address.slice(2).toLowerCase().padStart(64, "0")}` as Hex;
}

function stringifyArg(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(stringifyArg);
  return value;
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "restricted-agent-account-auditor/0.1" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response.json();
}

async function explorerLogs(params: {
  address: Address;
  fromBlock: bigint;
  toBlock: bigint;
  topic0?: Hex;
  topic2?: Hex;
  etherscanKey?: string;
}): Promise<{ source: string; hashes: Hex[]; error?: string }> {
  let topicExtra = params.topic0 ? `&topic0=${params.topic0}` : "";
  if (params.topic0 && params.topic2) {
    topicExtra += `&topic2=${params.topic2}&topic0_2_opr=and`;
  }
  const query = `&module=logs&action=getLogs&fromBlock=${params.fromBlock}&toBlock=${params.toBlock}&address=${params.address}${topicExtra}`;
  const sources = [{ source: "blockscout", url: `${BLOCKSCOUT}?${query.slice(1)}` }];
  if (params.etherscanKey) {
    sources.push({
      source: "etherscan",
      url: `${ETHERSCAN}?chainid=${SEPOLIA_CHAIN_ID}${query}&apikey=${params.etherscanKey}`,
    });
  }
  const errors: string[] = [];
  for (const { source, url } of sources) {
    try {
      const payload = (await getJson(url)) as {
        status?: string;
        message?: string;
        result?: Array<{ transactionHash?: string }>;
      };
      if (payload.status === "1" && Array.isArray(payload.result)) {
        const hashes = payload.result.flatMap((row) => row.transactionHash?.toLowerCase() ?? []);
        return { source, hashes: [...new Set(hashes)] as Hex[] };
      }
      errors.push(`${source} ${payload.message ?? payload.status}`);
    } catch (error) {
      errors.push(`${source} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { source: "none", hashes: [], error: errors.join("; ") };
}

async function chunkedLogs(
  client: PublicClient,
  params: { address: Address; fromBlock: bigint; toBlock: bigint; topics?: (Hex | null)[] },
): Promise<Hex[]> {
  const hashes = new Set<string>();
  const step = 9n;
  for (let start = params.fromBlock; start <= params.toBlock; start += step + 1n) {
    const end = start + step > params.toBlock ? params.toBlock : start + step;
    // Raw eth_getLogs: viem's getLogs takes event/args, not `topics`, and
    // silently drops a raw topics filter (it returned every EntryPoint log).
    const logs = (await client.request({
      method: "eth_getLogs",
      params: [
        {
          address: params.address,
          fromBlock: toHex(start),
          toBlock: toHex(end),
          ...(params.topics ? { topics: params.topics } : {}),
        },
      ],
    } as never)) as Array<{ transactionHash: Hex }>;
    for (const item of logs) hashes.add(item.transactionHash.toLowerCase());
  }
  return [...hashes] as Hex[];
}

function decodeRevert(data?: Hex | string | null): Json | null {
  if (!data || data === "0x") return null;
  const hex = (data.startsWith("0x") ? data : `0x${data}`) as Hex;
  for (const abi of [accountAbi, entryPointAbi]) {
    try {
      const decoded = decodeErrorResult({ abi, data: hex });
      return { errorName: decoded.errorName, args: stringifyArg(decoded.args) };
    } catch {
    }
  }
  return { raw: hex };
}

function decodeCall(callData: Hex): Json | null {
  if (!callData.startsWith(EXECUTE_USER_OP_SELECTOR)) {
    return { kind: "unknown", selector: callData.slice(0, 10) };
  }
  const inner = `0x${callData.slice(10)}` as Hex;
  try {
    const decoded = decodeFunctionData({ abi: accountAbi, data: inner });
    if (decoded.functionName !== "execute") return { kind: decoded.functionName };
    const [target, value, data] = decoded.args as readonly [Address, bigint, Hex];
    if (!data || data === "0x") {
      return { kind: "ethTransfer", to: target, value: value.toString() };
    }
    try {
      const innerFn = decodeFunctionData({ abi: accountAbi, data });
      if (innerFn.functionName === "payUsd") {
        const [to, usdAmount] = innerFn.args as readonly [Address, bigint];
        return { kind: "payUsd", to, usdAmount: usdAmount.toString(), value: value.toString() };
      }
      return { kind: "selfCall", functionName: innerFn.functionName, to: target };
    } catch {
      return { kind: "call", to: target, value: value.toString(), data };
    }
  } catch {
    return { kind: "undecodable" };
  }
}

type Inspected = {
  transactionHash: Hex;
  blockNumber: bigint;
  status: "success" | "reverted";
  from: Address;
  to: Address | null;
  userOps: Json[];
  policyEvents: Json[];
  usdPayments: Json[];
  revertReasons: Json[];
  logCount: number;
  logTopics: string[];
};

function inspectReceipt(receipt: TransactionReceipt): Inspected {
  const userOps: Json[] = [];
  const policyEvents: Json[] = [];
  const usdPayments: Json[] = [];
  const revertReasons: Json[] = [];
  const logTopics: string[] = [];
  for (const item of receipt.logs) {
    logTopics.push(item.topics[0] ?? "0x");
    try {
      const decoded = decodeEventLog({ abi: entryPointAbi, data: item.data, topics: item.topics });
      if (decoded.eventName === "UserOperationEvent") {
        const args = decoded.args as {
          userOpHash: Hex;
          sender: Address;
          nonce: bigint;
          success: boolean;
          actualGasCost: bigint;
          actualGasUsed: bigint;
        };
        if (args.sender.toLowerCase() === ACCOUNT.toLowerCase()) {
          userOps.push({
            userOpHash: args.userOpHash,
            nonce: args.nonce.toString(),
            success: args.success,
            actualGasCost: args.actualGasCost.toString(),
            actualGasUsed: args.actualGasUsed.toString(),
          });
        }
      }
      if (decoded.eventName === "UserOperationRevertReason") {
        const args = decoded.args as {
          userOpHash: Hex;
          sender: Address;
          nonce: bigint;
          revertReason: Hex;
        };
        if (args.sender.toLowerCase() === ACCOUNT.toLowerCase()) {
          revertReasons.push({
            userOpHash: args.userOpHash,
            nonce: args.nonce.toString(),
            revertReason: args.revertReason,
            decoded: decodeRevert(args.revertReason),
          });
        }
      }
    } catch {
    }
    try {
      const decoded = decodeEventLog({ abi: accountAbi, data: item.data, topics: item.topics });
      if (decoded.eventName === "UsdPaymentExecuted") {
        usdPayments.push({ event: decoded.eventName, args: stringifyArg(decoded.args) });
      } else {
        policyEvents.push({
          event: decoded.eventName,
          args: stringifyArg(decoded.args),
          logIndex: item.logIndex,
        });
      }
    } catch {
    }
  }
  return {
    transactionHash: receipt.transactionHash,
    blockNumber: receipt.blockNumber,
    status: receipt.status,
    from: receipt.from,
    to: receipt.to,
    userOps,
    policyEvents,
    usdPayments,
    revertReasons,
    logCount: receipt.logs.length,
    logTopics,
  };
}

async function decodeHandleOpsCall(
  client: PublicClient,
  hash: Hex,
): Promise<Json[]> {
  const tx = await client.getTransaction({ hash });
  if (!tx.input || tx.input === "0x" || tx.to?.toLowerCase() !== ENTRY_POINT.toLowerCase()) return [];
  try {
    const decoded = decodeFunctionData({ abi: entryPointAbi, data: tx.input });
    if (decoded.functionName !== "handleOps") return [];
    const [ops] = decoded.args as readonly [
      Array<{ sender: Address; nonce: bigint; callData: Hex }>,
      Address,
    ];
    return ops
      .filter((op) => op.sender.toLowerCase() === ACCOUNT.toLowerCase())
      .map((op) => ({
        nonce: op.nonce.toString(),
        call: decodeCall(op.callData),
      }));
  } catch {
    return [];
  }
}

type PolicyState = {
  agent: Address | null;
  maxEthPerTx: bigint | null;
  maxEthPerDay: bigint | null;
  allowed: Record<string, boolean>;
  priceFeed: Address | null;
  maxOracleDelay: bigint | null;
  lastEventBlock: bigint | null;
};

function emptyPolicy(): PolicyState {
  return {
    agent: null,
    maxEthPerTx: null,
    maxEthPerDay: null,
    allowed: {},
    priceFeed: null,
    maxOracleDelay: null,
    lastEventBlock: null,
  };
}

function applyPolicyEvent(state: PolicyState, event: Json, blockNumber: bigint): void {
  const name = event.event as string;
  const args = event.args as Json;
  state.lastEventBlock = blockNumber;
  if (name === "AgentSet") state.agent = args.agent as Address;
  if (name === "LimitsSet") {
    state.maxEthPerTx = BigInt(args.maxEthPerTx as string);
    state.maxEthPerDay = BigInt(args.maxEthPerDay as string);
  }
  if (name === "AllowedSet") {
    state.allowed[(args.recipient as string).toLowerCase()] = Boolean(args.allowed);
  }
  if (name === "PriceFeedSet") state.priceFeed = args.feed as Address;
  if (name === "MaxOracleDelaySet") state.maxOracleDelay = BigInt(args.maxOracleDelay as string);
}

function policyAt(
  events: Array<{ blockNumber: bigint; event: Json }>,
  blockNumber: bigint,
): PolicyState {
  const state = emptyPolicy();
  for (const item of events) {
    if (item.blockNumber <= blockNumber) applyPolicyEvent(state, item.event, item.blockNumber);
  }
  return state;
}

async function readPolicyAt(client: PublicClient, blockNumber: bigint): Promise<Json> {
  const opts = { blockNumber };
  const [maxEthPerTx, maxEthPerDay, maxOracleDelay, priceFeed, agent] = await Promise.all([
    client.readContract({ address: ACCOUNT, abi: accountAbi, functionName: "maxEthPerTx", ...opts }),
    client.readContract({ address: ACCOUNT, abi: accountAbi, functionName: "maxEthPerDay", ...opts }),
    client.readContract({ address: ACCOUNT, abi: accountAbi, functionName: "maxOracleDelay", ...opts }),
    client.readContract({ address: ACCOUNT, abi: accountAbi, functionName: "priceFeed", ...opts }),
    client.readContract({ address: ACCOUNT, abi: accountAbi, functionName: "agent", ...opts }),
  ]);
  return { maxEthPerTx: maxEthPerTx.toString(), maxEthPerDay: maxEthPerDay.toString(), maxOracleDelay: maxOracleDelay.toString(), priceFeed, agent };
}

function matchEid(
  scenarios: Array<Json>,
  userOpHash?: string | null,
  txHash?: string | null,
): string | null {
  for (const row of scenarios) {
    if (userOpHash && typeof row.userOpHash === "string" && row.userOpHash.toLowerCase() === userOpHash.toLowerCase()) {
      return row.id as string;
    }
    if (txHash && typeof row.transactionHash === "string" && row.transactionHash.toLowerCase() === txHash.toLowerCase()) {
      return row.id as string;
    }
    const ops = row.operations as Array<Json> | undefined;
    if (ops) {
      for (const op of ops) {
        if (userOpHash && typeof op.userOpHash === "string" && op.userOpHash.toLowerCase() === userOpHash.toLowerCase()) {
          return op.id as string;
        }
      }
    }
  }
  return null;
}

function usdToEth(usdAmount: bigint, answer: bigint, decimals: number): bigint {
  return (usdAmount * 10n ** (18n + BigInt(decimals) - 8n)) / answer;
}

function toMd(report: Json): string {
  const a1 = report.A1 as Json;
  const a2 = report.A2 as Json;
  const a3 = report.A3 as Json;
  const a4 = report.A4 as Json;
  const a5 = report.A5 as Json;
  const a6 = report.A6 as Json;
  const cmp = report.comparison as Json;
  const lines: string[] = [];
  lines.push("# Reference auditor report");
  lines.push("");
  lines.push(`Chain id: ${report.chainId}. RPC host recorded in JSON. Pinned range ${report.fromBlock}–${report.toBlock}.`);
  lines.push("");
  lines.push("## A1 Total spent");
  lines.push("");
  lines.push(`Full range: **${a1.totalWei} wei** (${a1.totalEth} ETH).`);
  lines.push(`Original window through block ${TO_BLOCK}: **${(a1 as Json).originalWindowWei} wei**.`);
  lines.push("EntryPoint gas is excluded. Failed UserOps add nothing.");
  lines.push("");
  lines.push("## A2 Recipients");
  lines.push("");
  for (const row of a2.recipients as Json[]) {
    lines.push(`- ${row.recipient}: ${row.wei} wei (${row.eth} ETH) in ${JSON.stringify(row.transfers)}`);
  }
  if ((a2.recipients as Json[]).length === 0) lines.push("- none");
  lines.push("");
  lines.push("## A3 Policy in force");
  lines.push("");
  lines.push(a3.constructorFinding as string);
  lines.push("");
  lines.push("| Checkpoint | Event reconstruction | Archive eth_call | Match |");
  lines.push("|------------|---------------------|------------------|-------|");
  for (const row of a3.checkpoints as Json[]) {
    lines.push(`| ${row.label} (block ${row.blockNumber}) | ${JSON.stringify(row.fromEvents)} | ${JSON.stringify(row.fromArchive)} | ${row.match} |`);
  }
  lines.push("");
  lines.push("## A4 Attempted violations that reached the chain");
  lines.push("");
  lines.push("| E-ID | Tx | Block | Revert | UserOperationRevertReason |");
  lines.push("|------|----|-------|--------|---------------------------|");
  for (const row of a4.seen as Json[]) {
    lines.push(`| ${row.eid ?? "unmatched"} | ${row.transactionHash} | ${row.blockNumber} | ${JSON.stringify(row.revert)} | ${row.hasRevertReason} |`);
  }
  lines.push("");
  lines.push("Cannot be seen from chain data:");
  for (const item of a4.cannotSee as string[]) lines.push(`- ${item}`);
  lines.push("");
  lines.push("## A5 USD payment provenance");
  lines.push("");
  if ((a5.payments as Json[]).length === 0) lines.push("No `UsdPaymentExecuted` in range.");
  for (const pay of a5.payments as Json[]) {
    lines.push(`- tx ${pay.transactionHash}: usd=${pay.usdAmount} eth=${pay.ethAmount} round=${pay.roundId} answer=${pay.answer}`);
    lines.push(`  getRoundData match: ${pay.roundMatch}. Independent conversion ${pay.recomputedEth} (match=${pay.conversionMatch}).`);
  }
  lines.push(`E8 expected ${E8_WEI} wei: ${a5.e8Check}`);
  lines.push("");
  lines.push("## A6 Cross-check");
  lines.push("");
  lines.push(`Primary RPC receipts: ${a6.primaryReceipts}. Secondary RPC (${a6.secondaryHost}): ${a6.secondaryReceipts}.`);
  lines.push(`Explorer discovery: ${a6.explorerSource} (${a6.explorerTxCount} txs). RPC window scan: ${a6.rpcWindowTxCount} txs.`);
  lines.push(`RPC scan windows: ${(a6.rpcWindows as string[]).join(", ")}.`);
  lines.push(`Hash by hash: ${(a6.inBothSources as string[]).length} in both sources, ${(a6.onlyExplorer as string[]).length} only from the explorer, ${(a6.onlyRpcWindowScan as string[]).length} only from the RPC window scan.`);
  for (const h of a6.onlyExplorer as string[]) lines.push(`- only explorer: ${h}`);
  for (const h of a6.onlyRpcWindowScan as string[]) lines.push(`- only RPC window scan: ${h}`);
  if ((a6.mismatches as string[]).length === 0) lines.push("No receipt-field mismatches between primary and secondary RPC.");
  else for (const item of a6.mismatches as string[]) lines.push(`- ${item}`);
  lines.push("");
  lines.push("## Comparison with the scenario table");
  lines.push("");
  for (const item of cmp.notes as string[]) lines.push(`- ${item}`);
  lines.push("");
  return lines.join("\n");
}

async function main(): Promise<void> {
  loadDotEnv();
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  if (!rpcUrl) throw new Error("SEPOLIA_RPC_URL is required");
  const secondUrl = process.env.SECOND_RPC_URL || SECOND_RPC_DEFAULT;
  const etherscanKey = process.env.ETHERSCAN_API_KEY;
  const fromBlock = FROM_BLOCK;
  const toBlock = TO_BLOCK;

  const primary = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const secondary = createPublicClient({ chain: sepolia, transport: http(secondUrl) });
  const chainId = await primary.getChainId();
  if (chainId !== SEPOLIA_CHAIN_ID) {
    throw new Error(`refusing chain ${chainId}; expected ${SEPOLIA_CHAIN_ID}`);
  }

  const senderTopic = padTopic(ACCOUNT);
  const explorerAccount = await explorerLogs({
    address: ACCOUNT,
    fromBlock,
    toBlock,
    etherscanKey,
  });
  const explorerUserOp = await explorerLogs({
    address: ENTRY_POINT,
    fromBlock,
    toBlock,
    topic0: USER_OP_EVENT,
    topic2: senderTopic,
    etherscanKey,
  });
  const explorerRevert = await explorerLogs({
    address: ENTRY_POINT,
    fromBlock,
    toBlock,
    topic0: USER_OP_REVERT,
    topic2: senderTopic,
    etherscanKey,
  });

  const rpcHashes = new Set<string>();
  const [accountLogs, userOpLogs, revertLogs] = await Promise.all([
    chunkedLogs(primary, { address: ACCOUNT, fromBlock, toBlock }),
    chunkedLogs(primary, {
      address: ENTRY_POINT,
      fromBlock,
      toBlock,
      topics: [USER_OP_EVENT, null, senderTopic],
    }),
    chunkedLogs(primary, {
      address: ENTRY_POINT,
      fromBlock,
      toBlock,
      topics: [USER_OP_REVERT, null, senderTopic],
    }),
  ]);
  for (const h of [...accountLogs, ...userOpLogs, ...revertLogs]) rpcHashes.add(h.toLowerCase());

  const explorerSet = new Set<string>([
    ...explorerAccount.hashes,
    ...explorerUserOp.hashes,
    ...explorerRevert.hashes,
  ]);
  const allHashes = new Set<string>([
    ...explorerAccount.hashes,
    ...explorerUserOp.hashes,
    ...explorerRevert.hashes,
    ...rpcHashes,
  ]);

  const primaryInspected: Inspected[] = [];
  const mismatches: string[] = [];
  let secondaryReceipts = 0;
  for (const hash of [...allHashes].sort()) {
    const receipt = await primary.getTransactionReceipt({ hash: hash as Hex });
    const inspected = inspectReceipt(receipt);
    inspected.userOps.length || inspected.policyEvents.length || inspected.usdPayments.length
      ? primaryInspected.push(inspected)
      : receipt.to?.toLowerCase() === ACCOUNT.toLowerCase()
        ? primaryInspected.push(inspected)
        : null;
    try {
      const other = await secondary.getTransactionReceipt({ hash: hash as Hex });
      secondaryReceipts += 1;
      if (other.status !== receipt.status) {
        mismatches.push(`${hash}: status ${receipt.status} vs ${other.status}`);
      }
      if (other.logs.length !== receipt.logs.length) {
        mismatches.push(`${hash}: logCount ${receipt.logs.length} vs ${other.logs.length}`);
      }
      const a = receipt.logs.map((l: Log) => l.topics[0]).join(",");
      const b = other.logs.map((l: Log) => l.topics[0]).join(",");
      if (a !== b) mismatches.push(`${hash}: log topic0 mismatch`);
    } catch (error) {
      mismatches.push(
        `${hash}: secondary RPC getTransactionReceipt failed (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  const relevant = primaryInspected
    .filter((row) => row.blockNumber >= fromBlock && row.blockNumber <= toBlock)
    .sort((a, b) => Number(a.blockNumber - b.blockNumber));

  const callsByTx = new Map<string, Json[]>();
  for (const row of relevant) {
    if (row.to?.toLowerCase() === ENTRY_POINT.toLowerCase()) {
      callsByTx.set(row.transactionHash.toLowerCase(), await decodeHandleOpsCall(primary, row.transactionHash));
    }
  }

  const spends: Array<{ to: string; wei: bigint; source: string; tx: Hex; block: bigint }> = [];
  for (const row of relevant) {
    for (const usd of row.usdPayments) {
      const args = (usd as Json).args as Json;
      spends.push({
        to: (args.recipient as string).toLowerCase(),
        wei: BigInt(args.ethAmount as string),
        source: "UsdPaymentExecuted",
        tx: row.transactionHash,
        block: row.blockNumber,
      });
    }
    const calls = callsByTx.get(row.transactionHash.toLowerCase()) ?? [];
    for (const userOp of row.userOps) {
      if (!userOp.success) continue;
      const call = calls.find((item) => (item as Json).nonce === userOp.nonce);
      const decoded = call ? ((call as Json).call as Json) : null;
      if (decoded?.kind === "ethTransfer") {
        spends.push({
          to: (decoded.to as string).toLowerCase(),
          wei: BigInt(decoded.value as string),
          source: "nativeTransfer",
          tx: row.transactionHash,
          block: row.blockNumber,
        });
      }
    }
  }

  const total = spends.reduce((acc, s) => acc + s.wei, 0n);
  const byRecipient = new Map<string, { wei: bigint; transfers: string[] }>();
  for (const s of spends) {
    const cur = byRecipient.get(s.to) ?? { wei: 0n, transfers: [] };
    cur.wei += s.wei;
    cur.transfers.push(`${s.source}:${s.wei.toString()}@${s.block}`);
    byRecipient.set(s.to, cur);
  }

  const policyEvents: Array<{ blockNumber: bigint; tx: Hex; event: Json }> = [];
  for (const row of relevant) {
    for (const event of row.policyEvents) {
      policyEvents.push({ blockNumber: row.blockNumber, tx: row.transactionHash, event });
    }
  }

  // AUDIT_CHECKPOINTS="label@block;label@block" replaces the pinned checkpoints.
  const checkpoints = process.env.AUDIT_CHECKPOINTS
    ? process.env.AUDIT_CHECKPOINTS.split(";")
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => {
          const at = c.lastIndexOf("@");
          return { label: c.slice(0, at), blockNumber: BigInt(c.slice(at + 1)) };
        })
    : [
        { label: "deployed, before any setter", blockNumber: 12162883n },
        { label: "after setAgent, before LimitsSet", blockNumber: 12162891n },
        { label: "after setup", blockNumber: 12162899n },
        { label: "E4-1 (lowered limits)", blockNumber: 12162929n },
        { label: "E4-3", blockNumber: 12162968n },
        { label: "E3", blockNumber: 12162988n },
        { label: "E10", blockNumber: 12163006n },
        { label: "E11a (delay 1)", blockNumber: 12163052n },
        { label: "E11b (no-code feed)", blockNumber: 12163091n },
        { label: "after Restore", blockNumber: 12163095n },
        { label: "E8", blockNumber: 12163183n },
        { label: "E6 (end of range)", blockNumber: 12163257n },
      ];
  const checkpointRows: Json[] = [];
  for (const cp of checkpoints) {
    const fromEvents = policyAt(policyEvents, cp.blockNumber);
    let fromArchive: Json | { error: string } = { error: "skipped" };
    let match = "n/a";
    try {
      fromArchive = await readPolicyAt(primary, cp.blockNumber);
      const evLimits = fromEvents.maxEthPerTx?.toString() ?? "0";
      const archLimits = (fromArchive as Json).maxEthPerTx as string;
      const evFeed = (fromEvents.priceFeed ?? "0x0000000000000000000000000000000000000000").toLowerCase();
      const archFeed = ((fromArchive as Json).priceFeed as string).toLowerCase();
      match = String(evLimits === archLimits && evFeed === archFeed);
    } catch (error) {
      fromArchive = { error: error instanceof Error ? error.message : String(error) };
      match = "archive-call-failed";
    }
    checkpointRows.push({
      label: cp.label,
      blockNumber: cp.blockNumber.toString(),
      fromEvents: {
        agent: fromEvents.agent,
        maxEthPerTx: fromEvents.maxEthPerTx?.toString() ?? null,
        maxEthPerDay: fromEvents.maxEthPerDay?.toString() ?? null,
        priceFeed: fromEvents.priceFeed,
        maxOracleDelay: fromEvents.maxOracleDelay?.toString() ?? null,
        lastEventBlock: fromEvents.lastEventBlock?.toString() ?? null,
      },
      fromArchive,
      match,
    });
  }

  let scenarios: Json[] = [];
  let expectedSpends: Json[] = [];
  try {
    const evidence = JSON.parse(readFileSync(resolve(EVAL, process.env.AUDIT_SCENARIOS ?? "rerun/scenarios.json"), "utf8")) as {
      scenarios: Json[];
      expectedSpends?: Json[];
    };
    scenarios = evidence.scenarios;
    expectedSpends = evidence.expectedSpends ?? [];
  } catch {
    scenarios = [];
  }

  const seenViolations: Json[] = [];
  for (const row of relevant) {
    for (const userOp of row.userOps) {
      if (userOp.success) continue;
      const revert = row.revertReasons.find((item) => item.userOpHash === userOp.userOpHash);
      seenViolations.push({
        eid: matchEid(scenarios, userOp.userOpHash as string, row.transactionHash),
        transactionHash: row.transactionHash,
        blockNumber: row.blockNumber.toString(),
        userOpHash: userOp.userOpHash,
        nonce: userOp.nonce,
        revert: revert ? revert.decoded : null,
        hasRevertReason: Boolean(revert),
        etherscan: `https://sepolia.etherscan.io/tx/${row.transactionHash}`,
      });
    }
  }

  const payments: Json[] = [];
  let e8Check = `UsdPaymentExecuted with ${E8_WEI} not found`;
  for (const row of relevant) {
    for (const usd of row.usdPayments) {
      const args = (usd as Json).args as Json;
      const roundId = BigInt(args.roundId as string);
      const eventAnswer = BigInt(args.answer as string);
      const eventDecimals = Number(args.decimals);
      const eventUpdated = BigInt(args.updatedAt as string);
      const eventFeed = args.feed as Address;
      const ethAmount = BigInt(args.ethAmount as string);
      const usdAmount = BigInt(args.usdAmount as string);
      const round = await primary.readContract({
        address: eventFeed,
        abi: aggregatorAbi,
        functionName: "getRoundData",
        args: [roundId],
      });
      const [gotRound, gotAnswer, , gotUpdated] = round;
      const recomputed = usdToEth(usdAmount, gotAnswer, eventDecimals);
      const roundMatch =
        gotRound === roundId && gotAnswer === eventAnswer && gotUpdated === eventUpdated;
      const conversionMatch = recomputed === ethAmount;
      const rowJson = {
        transactionHash: row.transactionHash,
        recipient: args.recipient,
        usdAmount: usdAmount.toString(),
        ethAmount: ethAmount.toString(),
        feed: eventFeed,
        roundId: roundId.toString(),
        answer: eventAnswer.toString(),
        decimals: eventDecimals,
        updatedAt: eventUpdated.toString(),
        getRoundData: {
          roundId: gotRound.toString(),
          answer: gotAnswer.toString(),
          updatedAt: gotUpdated.toString(),
        },
        roundMatch,
        recomputedEth: recomputed.toString(),
        conversionMatch,
      };
      payments.push(rowJson);
      if (ethAmount === E8_WEI) {
        e8Check = conversionMatch && roundMatch
          ? `match: event, getRoundData, and recomputed wei are ${E8_WEI}`
          : `mismatch: event ${ethAmount} recomputed ${recomputed} roundMatch=${roundMatch}`;
      }
    }
  }

  const comparisonNotes: string[] = [];
  if (expectedSpends.length === 0) {
    comparisonNotes.push("A1: scenarios.json has no expectedSpends; no expectation to compare against.");
  } else {
    const inRange = expectedSpends.filter(
      (e) => BigInt(e.blockNumber as number) >= fromBlock && BigInt(e.blockNumber as number) <= toBlock,
    );
    const expectedTotal = inRange.reduce((acc, e) => acc + BigInt(e.wei as string), 0n);
    const key = (tx: string, to: string, wei: string) => `${tx.toLowerCase()}|${to.toLowerCase()}|${wei}`;
    const observedKeys = new Set(spends.map((s) => key(s.tx, s.to, s.wei.toString())));
    const expectedKeys = new Set(
      inRange.map((e) => key(e.transactionHash as string, e.recipient as string, e.wei as string)),
    );
    const missing = inRange.filter(
      (e) => !observedKeys.has(key(e.transactionHash as string, e.recipient as string, e.wei as string)),
    );
    const unexpected = spends.filter((s) => !expectedKeys.has(key(s.tx, s.to, s.wei.toString())));
    comparisonNotes.push(
      `A1 original window (to block ${TO_BLOCK}): expected ${expectedTotal} wei from scenarios.json, observed ${total} (${total === expectedTotal ? "match" : "MISMATCH"}).`,
      `A1 full range: expected ${expectedTotal} wei from scenarios.json expectedSpends (${inRange.map((e) => e.id).join(", ")}), observed ${total} (${total === expectedTotal ? "match" : "MISMATCH"}).`,
      `A1 per transfer: ${missing.length} expected spend(s) not observed${missing.length ? ` (${missing.map((e) => e.id).join(", ")})` : ""}; ${unexpected.length} observed spend(s) not in scenarios.json${unexpected.length ? ` (${unexpected.map((s) => `${s.tx}@${s.block}`).join(", ")})` : ""}.`,
    );
  }
  comparisonNotes.push(
    `A4 on-chain failed UserOps: ${seenViolations.length}; unmatched to a scenario: ${seenViolations.filter((v) => !v.eid).length}. E5 is absent, as expected.`,
    `A5 UsdPaymentExecuted count: ${payments.length} (E8 only, unless later USD payments succeeded).`,
  );
  if (scenarios.length) {
    for (const row of scenarios) {
      if (row.id === "E5") {
        const found = seenViolations.some((v) => v.eid === "E5");
        comparisonNotes.push(`E5 on-chain match: ${found ? "unexpectedly present" : "absent (expected)"}`);
      }
    }
  }

  const report: Json = {
    chainId,
    rpcHost: new URL(rpcUrl).host,
    secondaryHost: new URL(secondUrl).host,
    fromBlock: fromBlock.toString(),
    toBlock: toBlock.toString(),
    account: ACCOUNT,
    entryPoint: ENTRY_POINT,
    feed: FEED,
    owner: OWNER,
    agent: AGENT,
    A1: {
      totalWei: total.toString(),
      totalEth: formatEther(total),
      originalWindowWei: total.toString(),
      items: spends.map((s) => ({ ...s, wei: s.wei.toString(), block: s.block.toString() })),
    },
    A2: {
      recipients: [...byRecipient.entries()].map(([recipient, v]) => ({
        recipient,
        wei: v.wei.toString(),
        eth: formatEther(v.wei),
        transfers: v.transfers,
      })),
    },
    A3: {
      constructorFinding:
        "The constructor / initializer emits no policy event. Storage is owner, EntryPoint only. The zero policy until the first AgentSet/LimitsSet/AllowedSet/PriceFeedSet/MaxOracleDelaySet is not recoverable from logs.",
      policyEvents: policyEvents.map((e) => ({
        blockNumber: e.blockNumber.toString(),
        tx: e.tx,
        event: e.event,
      })),
      checkpoints: checkpointRows,
    },
    A4: {
      seen: seenViolations,
      cannotSee: [
        "E5: unauthorised signature failed in validateUserOp / bundler simulation. FailedOp AA24 was never mined, so there is no UserOperationEvent and no account log.",
        "Bundler JSON-RPC refusals (-32603 simulation, -32602 gas price) are not on chain unless someone later submitted handleOps.",
        "Account events inside a reverted executeUserOp are rolled back.",
        "E11-missing reverts with empty data, so UserOperationRevertReason is absent even though the UserOperation landed.",
      ],
    },
    A5: { payments, e8Check },
    A6: {
      primaryReceipts: relevant.length,
      secondaryReceipts,
      secondaryHost: new URL(secondUrl).host,
      explorerSource: `${explorerAccount.source}/${explorerUserOp.source}`,
      explorerTxCount: explorerSet.size,
      rpcWindowTxCount: rpcHashes.size,
      rpcWindows: [`${fromBlock}-${toBlock}`],
      inBothSources: [...explorerSet].filter((h) => rpcHashes.has(h)).sort(),
      onlyExplorer: [...explorerSet].filter((h) => !rpcHashes.has(h)).sort(),
      onlyRpcWindowScan: [...rpcHashes].filter((h) => !explorerSet.has(h)).sort(),
      explorerErrors: [explorerAccount.error, explorerUserOp.error, explorerRevert.error].filter(Boolean),
      mismatches,
    },
    comparison: { notes: comparisonNotes },
  };

  const outDir = resolve(EVAL, process.env.AUDIT_OUT_DIR ?? "out/audit");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "auditor_report.json"), JSON.stringify(report, jsonReplacer, 2) + "\n");
  writeFileSync(resolve(outDir, "auditor_report.md"), toMd(report));
  console.log("chainId", chainId);
  console.log("range", fromBlock.toString(), toBlock.toString());
  console.log("A1", total.toString());
  console.log("wrote", resolve(outDir, "auditor_report.md"));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

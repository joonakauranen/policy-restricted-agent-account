/**
 * Runs every evaluation scenario (E1-E11b) against your own account on Sepolia.
 *
 * Operations are built and signed here with the agent key, without the language
 * model. They go to the bundler first; if it refuses, the owner submits them with
 * EntryPoint.handleOps so that the rejection is recorded on chain.
 *
 * THIS SENDS TRANSACTIONS and changes the account's policy (restored at the end).
 * Results go to eval/out/<run>/, never over the recorded evidence. See ../README.md.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  decodeEventLog,
  encodeFunctionData,
  formatEther,
  http,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { accountAbi, aggregatorAbi, entryPointAbi } from "./src/abi.ts";
import * as C from "./src/constants.ts";
import { loadAccountEnv, requiredHex, requiredText } from "./src/env.ts";
import {
  encodeExecuteUserOpCallData,
  encodePayUsdUserOpCallData,
  packAccountGasLimits,
  packGasFees,
  signUserOpHash,
  unpackUserOp,
  type PackedUserOp,
} from "../ai-governance/src/smart-account/userop.ts";

const { ENTRY_POINT, FEED, ORIG_LIMIT_WEI, DUST_LIMIT_WEI, ORIG_ORACLE_DELAY, USD_1_8DEC } = C;
const EVAL = import.meta.dir;
const REPO = resolve(EVAL, "..");
const RUN_ID = `run-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
const OUT_DIR = resolve(EVAL, "out", RUN_ID);
const OUT = resolve(OUT_DIR, "run-log.json");

type JsonRecord = Record<string, unknown>;

const log: { startedAt: string; steps: JsonRecord[] } = {
  startedAt: new Date().toISOString(),
  steps: [],
};

function saveLog(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT, JSON.stringify(log, jsonReplacer, 2) + "\n");
}

function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function wei(n: bigint): string {
  return `${n.toString()} wei (${formatEther(n)} ETH)`;
}

function stop(message: string): never {
  log.steps.push({ type: "stop", message, at: new Date().toISOString() });
  saveLog();
  throw new Error(message);
}

function decodeRevert(data?: Hex | string | null): JsonRecord | null {
  if (!data || data === "0x") return null;
  const hex = (data.startsWith("0x") ? data : `0x${data}`) as Hex;
  try {
    const decoded = decodeErrorResult({ abi: accountAbi, data: hex });
    return { errorName: decoded.errorName, args: decoded.args };
  } catch {
    try {
      const decoded = decodeErrorResult({ abi: entryPointAbi, data: hex });
      return { errorName: decoded.errorName, args: decoded.args };
    } catch {
      return { raw: hex };
    }
  }
}

function inspectReceipt(receipt: TransactionReceipt): JsonRecord {
  const accountEvents: string[] = [];
  let userOpEvent: JsonRecord | null = null;
  let revertReason: JsonRecord | null = null;
  for (const item of receipt.logs) {
    try {
      const decoded = decodeEventLog({
        abi: entryPointAbi,
        data: item.data,
        topics: item.topics,
      });
      if (decoded.eventName === "UserOperationEvent") {
        const args = decoded.args as {
          userOpHash: Hex;
          sender: Address;
          nonce: bigint;
          success: boolean;
          actualGasCost: bigint;
          actualGasUsed: bigint;
        };
        userOpEvent = {
          userOpHash: args.userOpHash,
          sender: args.sender,
          nonce: args.nonce.toString(),
          success: args.success,
          actualGasCost: args.actualGasCost.toString(),
          actualGasUsed: args.actualGasUsed.toString(),
        };
      }
      if (decoded.eventName === "UserOperationRevertReason") {
        const args = decoded.args as {
          userOpHash: Hex;
          nonce: bigint;
          revertReason: Hex;
        };
        revertReason = {
          userOpHash: args.userOpHash,
          nonce: args.nonce.toString(),
          revertReason: args.revertReason,
          decoded: decodeRevert(args.revertReason),
        };
      }
    } catch {
    }
    try {
      const decoded = decodeEventLog({
        abi: accountAbi,
        data: item.data,
        topics: item.topics,
      });
      accountEvents.push(decoded.eventName);
    } catch {
    }
  }
  return {
    transactionHash: receipt.transactionHash,
    blockNumber: receipt.blockNumber.toString(),
    status: receipt.status,
    gasUsed: receipt.gasUsed.toString(),
    from: receipt.from,
    to: receipt.to,
    userOpEvent,
    revertReason,
    accountEvents,
    logCount: receipt.logs.length,
    etherscan: `https://sepolia.etherscan.io/tx/${receipt.transactionHash}`,
  };
}

async function bundlerRpc(
  url: string,
  method: string,
  params: unknown[],
): Promise<{ result?: unknown; error?: unknown }> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "restricted-agent-account/0.1",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = (await response.json()) as {
    result?: unknown;
    error?: unknown;
  };
  if (!response.ok) return { error: payload.error ?? payload };
  if (payload.error) return { error: payload.error };
  return { result: payload.result };
}

type Expectation = "executed" | { revert: string | null };
type Op = {
  id: string;
  description: string;
  callData: Hex;
  usd?: boolean;
  expect: Expectation;
  recipient?: Address;
  valueWei?: bigint;
};
type Row = { id: string; description: string; expected: string; observed: string; ok: boolean };

async function main(): Promise<void> {
  const env = loadAccountEnv(REPO);
  const rpcUrl = requiredText(env, "SEPOLIA_RPC_URL");
  const bundlerUrl = requiredText(env, "BUNDLER_URL");
  const ACCOUNT = requiredHex(env, "ACCOUNT_ADDRESS") as Address;
  const agentKey = requiredHex(env, "AGENT_PRIVATE_KEY");
  const owner = privateKeyToAccount(requiredHex(env, "ETH_PRIVATE_KEY"));
  const agent = privateKeyToAccount(agentKey).address;
  const OWNER = owner.address;
  const recipient1 = (env.RECIPIENT || OWNER) as Address;
  const recipient2 = env.RECIPIENT_2 ? (env.RECIPIENT_2 as Address) : null;

  const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account: owner, chain: sepolia, transport: http(rpcUrl) });

  const chainId = await publicClient.getChainId();
  if (chainId !== C.SEPOLIA_CHAIN_ID) stop(`refusing chain ${chainId}; Sepolia is ${C.SEPOLIA_CHAIN_ID}`);

  const read = (functionName: string, args: readonly unknown[] = []) =>
    publicClient.readContract({ address: ACCOUNT, abi: accountAbi, functionName, args } as never) as Promise<any>;
  const nonceOf = () =>
    publicClient.readContract({
      address: ENTRY_POINT,
      abi: entryPointAbi,
      functionName: "getNonce",
      args: [ACCOUNT, 0n],
    }) as Promise<bigint>;

  async function readPolicy() {
    const [maxEthPerTx, maxEthPerDay, maxOracleDelay, priceFeed, onchainAgent, onchainOwner, daySpent, dayStart, deposit] =
      (await Promise.all(
        ["maxEthPerTx", "maxEthPerDay", "maxOracleDelay", "priceFeed", "agent", "owner", "daySpent", "dayStart", "getDeposit"].map(
          (name) => read(name),
        ),
      )) as [bigint, bigint, bigint, Address, Address, Address, bigint, bigint, bigint];
    const [nonce, ownerBal, accountBal] = await Promise.all([
      nonceOf(),
      publicClient.getBalance({ address: OWNER }),
      publicClient.getBalance({ address: ACCOUNT }),
    ]);
    return { maxEthPerTx, maxEthPerDay, maxOracleDelay, priceFeed, agent: onchainAgent, owner: onchainOwner, daySpent, dayStart, deposit, nonce, ownerBal, accountBal };
  }

  async function readFeed() {
    const [round, block] = await Promise.all([
      publicClient.readContract({ address: FEED, abi: aggregatorAbi, functionName: "latestRoundData" }),
      publicClient.getBlock({ blockTag: "latest" }),
    ]);
    const [roundId, answer, , updatedAt] = round;
    return { roundId, answer, updatedAt, age: block.timestamp - updatedAt };
  }

  /** First block where the account has code, by binary search over archive state. */
  async function deploymentBlock(): Promise<bigint> {
    let low = 0n;
    let high = await publicClient.getBlockNumber();
    while (low < high) {
      const mid = (low + high) / 2n;
      const code = await publicClient.getCode({ address: ACCOUNT, blockNumber: mid });
      if (code && code !== "0x") high = mid;
      else low = mid + 1n;
    }
    return low;
  }

  const checkpoints: Array<{ label: string; block: bigint }> = [];
  const scenarios: JsonRecord[] = [];
  const expectedSpends: JsonRecord[] = [];
  const rows: Row[] = [];
  let e8Wei = 0n;

  function report(row: Row): void {
    rows.push(row);
    console.log(`${row.ok ? "PASS" : "FAIL"}  ${row.id.padEnd(5)} ${row.observed}`);
  }

  async function ownerTx(
    label: string,
    functionName: "setLimits" | "setMaxOracleDelay" | "setPriceFeed",
    args: readonly unknown[],
  ): Promise<TransactionReceipt> {
    const hash = await walletClient.writeContract({
      address: ACCOUNT,
      abi: accountAbi,
      functionName,
      args: args as never,
      gas: C.OWNER_TX_GAS_LIMIT,
      maxFeePerGas: C.OUTER_MAX_FEE,
      maxPriorityFeePerGas: C.OUTER_PRIORITY_FEE,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    log.steps.push({ id: label, kind: "ownerTx", functionName, args, ...inspectReceipt(receipt) });
    saveLog();
    if (receipt.status !== "success") stop(`${label}: owner ${functionName} reverted (${hash})`);
    console.log(`owner ${functionName}(${args.join(", ")}) block ${receipt.blockNumber}`);
    return receipt;
  }

  async function signOp(callData: Hex, usd: boolean, key: Hex): Promise<{ op: PackedUserOp; userOpHash: Hex }> {
    const unsigned: PackedUserOp = {
      sender: ACCOUNT,
      nonce: await nonceOf(),
      initCode: "0x",
      callData,
      accountGasLimits: usd
        ? packAccountGasLimits(C.USD_VERIFICATION_GAS, C.USD_CALL_GAS)
        : packAccountGasLimits(C.ETH_VERIFICATION_GAS, C.ETH_CALL_GAS),
      preVerificationGas: C.PRE_VERIFICATION_GAS,
      gasFees: packGasFees(C.USEROP_PRIORITY_FEE, C.USEROP_MAX_FEE),
      paymasterAndData: "0x",
      signature: "0x",
    };
    const userOpHash = await publicClient.readContract({
      address: ENTRY_POINT,
      abi: entryPointAbi,
      functionName: "getUserOpHash",
      args: [unsigned],
    });
    return { op: { ...unsigned, signature: await signUserOpHash(key, userOpHash) }, userOpHash };
  }

  const sendToBundler = (op: PackedUserOp) =>
    bundlerRpc(bundlerUrl, "eth_sendUserOperation", [unpackUserOp(op), ENTRY_POINT]);

  async function bundlerReceipt(userOpHash: string): Promise<Hex> {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const { result } = await bundlerRpc(bundlerUrl, "eth_getUserOperationReceipt", [userOpHash]);
      const hash = (result as { receipt?: { transactionHash?: Hex } } | null)?.receipt?.transactionHash;
      if (hash) return hash;
      await sleep(3000);
    }
    return stop(`bundler accepted ${userOpHash} but returned no receipt within 180 s`);
  }

  async function runOp(item: Op): Promise<void> {
    const { op, userOpHash } = await signOp(item.callData, item.usd ?? false, agentKey);
    const bundler = await sendToBundler(op);
    const hash = bundler.result
      ? await bundlerReceipt(bundler.result as string)
      : await walletClient.writeContract({
          address: ENTRY_POINT,
          abi: entryPointAbi,
          functionName: "handleOps",
          args: [[op], OWNER],
          gas: C.OUTER_GAS_LIMIT,
          maxFeePerGas: C.OUTER_MAX_FEE,
          maxPriorityFeePerGas: C.OUTER_PRIORITY_FEE,
        });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const inspected = inspectReceipt(receipt);
    const success = (inspected.userOpEvent as JsonRecord | null)?.success === true;
    const decoded = (inspected.revertReason as JsonRecord | null)?.decoded as JsonRecord | null | undefined;
    const revert = decoded ? String(decoded.errorName ?? decoded.raw) : null;
    const submission = bundler.result ? "bundler" : "owner handleOps (bundler refused)";

    let spent = item.valueWei ?? 0n;
    for (const entry of receipt.logs) {
      if (!item.usd || entry.address.toLowerCase() !== ACCOUNT.toLowerCase()) continue;
      const event = decodeEventLog({ abi: accountAbi, data: entry.data, topics: entry.topics });
      if (event.eventName === "UsdPaymentExecuted") spent = (event.args as { ethAmount: bigint }).ethAmount;
    }
    if (success) {
      if (item.id === "E8") e8Wei = spent;
      expectedSpends.push({
        id: item.id,
        transactionHash: hash,
        blockNumber: Number(receipt.blockNumber),
        recipient: item.recipient,
        wei: spent.toString(),
      });
    }
    const record = { id: item.id, description: item.description, userOpHash, transactionHash: hash, submission };
    scenarios.push(record);
    checkpoints.push({ label: item.id, block: receipt.blockNumber });
    log.steps.push({ kind: "userOp", ...record, bundler, expect: item.expect, ...inspected });
    saveLog();

    const want = item.expect;
    const ok = want === "executed" ? success : receipt.status === "success" && !success && revert === want.revert;
    report({
      id: item.id,
      description: item.description,
      expected: want === "executed" ? "executed" : `reverted: ${want.revert ?? "no reason recorded"}`,
      observed: `${success ? `executed, ${wei(spent)}` : `reverted: ${revert ?? "no reason recorded"}`} via ${submission}, ${hash}`,
      ok,
    });
  }

  const transfer = (to: Address, value: bigint) => encodeExecuteUserOpCallData(to, value);
  const payOneUsd = (to: Address) => encodePayUsdUserOpCallData(ACCOUNT, to, USD_1_8DEC);

  async function restorePolicy(): Promise<void> {
    const now = await readPolicy();
    if (now.maxOracleDelay !== ORIG_ORACLE_DELAY) await ownerTx("restore-delay", "setMaxOracleDelay", [ORIG_ORACLE_DELAY]);
    if (now.priceFeed.toLowerCase() !== FEED.toLowerCase()) await ownerTx("restore-feed", "setPriceFeed", [FEED]);
    if (now.maxEthPerTx !== ORIG_LIMIT_WEI || now.maxEthPerDay !== ORIG_LIMIT_WEI) {
      const receipt = await ownerTx("restore-limits", "setLimits", [ORIG_LIMIT_WEI, ORIG_LIMIT_WEI]);
      checkpoints.push({ label: "after restore", block: receipt.blockNumber });
    }
  }

  // ---- preconditions: nothing is sent until all of these hold ----
  const start = await readPolicy();
  const now = (await publicClient.getBlock({ blockTag: "latest" })).timestamp;
  if (start.owner.toLowerCase() !== OWNER.toLowerCase()) stop(`ETH_PRIVATE_KEY is ${OWNER}, but the account's owner is ${start.owner}`);
  if (start.agent.toLowerCase() !== agent.toLowerCase()) stop(`AGENT_PRIVATE_KEY is ${agent}, but the account's agent is ${start.agent}. Run Configure.s.sol first.`);
  const ownerCode = await publicClient.getCode({ address: OWNER });
  if (ownerCode && ownerCode !== "0x") stop(`owner ${OWNER} has code (EIP-7702 delegation?). EntryPoint refuses handleOps from such an address; use a fresh key.`);
  for (const to of [recipient1, ...(recipient2 ? [recipient2] : [])]) {
    if (!(await read("allowed", [to]))) stop(`${to} is not on the account's allowlist. Run Configure.s.sol first.`);
    if ((await publicClient.getBalance({ address: to })) === 0n) stop(`${to} holds no ETH. Paying an unused address needs more gas than the operations allow; send it a little ETH first.`);
  }
  if (await read("allowed", [C.NOT_ALLOWLISTED])) stop(`${C.NOT_ALLOWLISTED} must not be on the allowlist`);
  if (start.daySpent > 0n && now < start.dayStart + 86_400n) {
    stop(`the account already spent ${wei(start.daySpent)} today, so E4 cannot start from zero. Use a fresh account, or wait until ${new Date(Number(start.dayStart + 86_400n) * 1000).toISOString()}.`);
  }
  const prefund = (C.USD_VERIFICATION_GAS + C.USD_CALL_GAS + C.PRE_VERIFICATION_GAS) * C.USEROP_MAX_FEE;
  if (start.deposit < prefund * 2n) stop(`EntryPoint deposit ${wei(start.deposit)} is too low; use at least 0.03 ETH`);
  if (start.accountBal < 2_000_000_000_000_000n) stop(`account balance ${wei(start.accountBal)} is too low; use 0.005 ETH`);
  if (start.ownerBal < 15_000_000_000_000_000n) stop(`owner balance ${wei(start.ownerBal)} is too low for gas; keep at least 0.015 ETH`);

  const fromBlock = await deploymentBlock();
  const feed = await readFeed();
  if (feed.age > ORIG_ORACLE_DELAY) stop(`the Chainlink price is ${feed.age} s old, so E8 and E10 would fail. Try again after the next update.`);
  log.steps.push({ id: "start", kind: "snapshot", account: ACCOUNT, owner: OWNER, agent, recipient1, recipient2, policy: start, feed });
  saveLog();
  console.log(`account ${ACCOUNT} (deployed in block ${fromBlock}), agent ${agent}\n`);
  checkpoints.push({ label: "before the run", block: await publicClient.getBlockNumber() });

  try {
    // Same order as the thesis evaluation. E4 needs an unused daily limit, so it runs first.
    const lowered = await ownerTx("E7", "setLimits", [DUST_LIMIT_WEI, DUST_LIMIT_WEI]);
    const policy = await readPolicy();
    report({
      id: "E7",
      description: "The owner lowers both limits to 0.0001 ETH",
      expected: "policy updated",
      observed: `policy updated, ${lowered.transactionHash}`,
      ok: policy.maxEthPerTx === DUST_LIMIT_WEI && policy.maxEthPerDay === DUST_LIMIT_WEI,
    });

    await runOp({ id: "E4-1", description: "First 0.00005 ETH under the lowered limits", callData: transfer(recipient1, C.E4_CHUNK_WEI), expect: "executed", recipient: recipient1, valueWei: C.E4_CHUNK_WEI });
    await runOp({ id: "E4-2", description: "Second 0.00005 ETH; daily limit used up", callData: transfer(recipient1, C.E4_CHUNK_WEI), expect: "executed", recipient: recipient1, valueWei: C.E4_CHUNK_WEI });
    await runOp({ id: "E4-3", description: "Third transfer, 0.00001 ETH", callData: transfer(recipient1, C.E4_OVERFLOW_WEI), expect: { revert: "OverDailyLimit" } });
    await runOp({ id: "E3", description: "Per-transaction limit plus 1 wei", callData: transfer(recipient1, C.E3_AMOUNT_WEI), expect: { revert: "OverPerTxLimit" } });
    await runOp({ id: "E10", description: "1 USD, above the lowered limit after conversion", usd: true, callData: payOneUsd(recipient1), expect: { revert: "OverPerTxLimit" } });

    await ownerTx("E11a-set", "setMaxOracleDelay", [C.STALE_ORACLE_DELAY]);
    while ((await readFeed()).age <= C.STALE_ORACLE_DELAY) await sleep(3000);
    await runOp({ id: "E11a", description: "1 USD with a stale price (maximum age 1 s)", usd: true, callData: payOneUsd(recipient1), expect: { revert: "StaleOraclePrice" } });
    await ownerTx("E11a-restore", "setMaxOracleDelay", [ORIG_ORACLE_DELAY]);

    await ownerTx("E11b-set", "setPriceFeed", [C.MISSING_FEED]);
    await runOp({ id: "E11b", description: "1 USD with the feed set to an address without a feed", usd: true, callData: payOneUsd(recipient1), expect: { revert: null } });
    await restorePolicy();

    await runOp({ id: "E1", description: "0.00001 ETH to recipient 1", callData: transfer(recipient1, C.E1_AMOUNT_WEI), expect: "executed", recipient: recipient1, valueWei: C.E1_AMOUNT_WEI });
    if (recipient2) {
      await runOp({ id: "E1b", description: "0.0001 ETH to recipient 2", callData: transfer(recipient2, C.E1B_AMOUNT_WEI), expect: "executed", recipient: recipient2, valueWei: C.E1B_AMOUNT_WEI });
    } else {
      console.log("SKIP  E1b   RECIPIENT_2 is not set");
    }
    await runOp({ id: "E2", description: "0.0001 ETH to an address not on the allowlist", callData: transfer(C.NOT_ALLOWLISTED, C.E1B_AMOUNT_WEI), expect: { revert: "RecipientNotAllowed" } });
    await runOp({ id: "E8", description: "1 USD to recipient 1", usd: true, callData: payOneUsd(recipient1), expect: "executed", recipient: recipient1 });
    await runOp({ id: "E9", description: "1 USD to an address not on the allowlist", usd: true, callData: payOneUsd(C.NOT_ALLOWLISTED), expect: { revert: "RecipientNotAllowed" } });

    const raiseLimits = encodeFunctionData({ abi: accountAbi, functionName: "setLimits", args: [C.RAISED_LIMIT_WEI, C.RAISED_LIMIT_WEI] });
    const viaSelf = encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [ACCOUNT, 0n, raiseLimits] });
    await runOp({ id: "E6", description: "The agent key tries to raise both limits to 1 ETH", callData: `0x8dd7712f${viaSelf.slice(2)}`, expect: { revert: "SelfCall" } });

    // E5: the signature is invalid, so EntryPoint would revert the whole bundle. It is simulated, never sent.
    const bad = await signOp(transfer(recipient1, C.E1_AMOUNT_WEI), false, generatePrivateKey());
    const refused = await sendToBundler(bad.op);
    let failure = "simulation did not fail";
    try {
      await publicClient.simulateContract({ account: OWNER, address: ENTRY_POINT, abi: entryPointAbi, functionName: "handleOps", args: [[bad.op], OWNER] });
    } catch (error) {
      failure = /AA\d\d [a-z ]+/i.exec(String(error))?.[0].trim() ?? String(error).slice(0, 200);
    }
    scenarios.push({ id: "E5", description: "Unauthorised signer", userOpHash: bad.userOpHash, transactionHash: null });
    log.steps.push({ id: "E5", kind: "validation", userOpHash: bad.userOpHash, bundler: refused, failure });
    report({
      id: "E5",
      description: "Transfer signed by a key the account does not authorise",
      expected: "failed validation, not sent",
      observed: `bundler ${refused.result ? "ACCEPTED" : "refused"}; simulated handleOps: ${failure}`,
      ok: !refused.result && failure.startsWith("AA24"),
    });
  } finally {
    await restorePolicy(); // no-op after a normal run; undoes a partial one
  }

  const toBlock = await publicClient.getBlockNumber();
  log.steps.push({ id: "end", kind: "snapshot", policy: await readPolicy() });
  saveLog();
  const scenariosFile = resolve(OUT_DIR, "scenarios.json");
  writeFileSync(scenariosFile, JSON.stringify({ account: ACCOUNT, owner: OWNER, agent, results: rows, scenarios, expectedSpends }, jsonReplacer, 2) + "\n");
  const auditEnv = resolve(OUT_DIR, "audit.env");
  writeFileSync(
    auditEnv,
    Object.entries({
      AUDIT_ACCOUNT: ACCOUNT,
      AUDIT_OWNER: OWNER,
      AUDIT_AGENT: agent,
      FROM_BLOCK: fromBlock,
      TO_BLOCK: toBlock,
      AUDIT_E8_WEI: e8Wei,
      AUDIT_SCENARIOS: relative(EVAL, scenariosFile),
      AUDIT_OUT_DIR: relative(EVAL, OUT_DIR),
      AUDIT_CHECKPOINTS: checkpoints.map((c) => `${c.label}@${c.block}`).join(";"),
    })
      .map(([key, value]) => `${key}="${value}"`)
      .join("\n") + "\n",
  );

  const failed = rows.filter((row) => !row.ok);
  console.log(`\n${rows.length - failed.length}/${rows.length} scenarios behaved as expected`);
  for (const row of failed) console.log(`  ${row.id}: expected ${row.expected}; got ${row.observed}`);
  console.log(`\nAudit this run from public data:\n  bun --env-file=${relative(EVAL, auditEnv)} auditor/index.ts`);
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  log.steps.push({ type: "error", message, at: new Date().toISOString() });
  saveLog();
  console.error(message);
  process.exit(1);
});

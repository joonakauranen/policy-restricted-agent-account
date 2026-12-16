import { Service, type IAgentRuntime, logger } from "@elizaos/core";
import type { Address, Hex } from "viem";
import { remainingWei } from "./policy.ts";
import { getRuntimeSetting } from "./settings.ts";
import {
  DEFAULT_SMART_ACCOUNT_ADDRESS,
  SMART_ACCOUNT_SERVICE_TYPE,
  isEthAddress,
  normalizeAddress,
  parseAllowlist,
  type HexAddress,
  type SmartAccount,
  type TransferRequest,
  type TransferResult,
  type UsdPaymentRequest,
} from "./types.ts";
import {
  createBundlerSubmitter,
  createPublicRpcClient,
  createViemAccountReader,
  ethToWei,
  mapRevertToReason,
  normalizePrivateKey,
  submitAgentTransfer,
  submitAgentUsdPayment,
  usdToAmount8dec,
  weiToEthNumber,
  type AccountReader,
  type AccountSnapshot,
  type UserOpSubmitter,
} from "./userop.ts";

export type OnchainSmartAccountDeps = {
  reader?: AccountReader;
  submitter?: UserOpSubmitter;
  nowSeconds?: () => number;
};

export class OnchainSmartAccountService
  extends Service
  implements SmartAccount
{
  static serviceType = SMART_ACCOUNT_SERVICE_TYPE;
  capabilityDescription =
    "On-chain RestrictedAgentAccount: allowlist plus per-tx and per-day ETH caps";

  address: HexAddress = DEFAULT_SMART_ACCOUNT_ADDRESS;
  private displayAllowlist: HexAddress[] = [];
  private snapshot: AccountSnapshot = {
    maxEthPerTx: 0n,
    maxEthPerDay: 0n,
    dayStart: 0n,
    daySpent: 0n,
  };
  private agentPrivateKey: Hex | null = null;
  private reader: AccountReader | null;
  private submitter: UserOpSubmitter | null;
  private nowSeconds: () => number;

  constructor(runtime?: IAgentRuntime, deps: OnchainSmartAccountDeps = {}) {
    super(runtime);
    this.reader = deps.reader ?? null;
    this.submitter = deps.submitter ?? null;
    this.nowSeconds = deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  static async start(
    runtime: IAgentRuntime,
    deps: OnchainSmartAccountDeps = {},
  ): Promise<OnchainSmartAccountService> {
    logger.info("Starting on-chain smart account service");
    const service = new OnchainSmartAccountService(runtime, deps);
    await service.connect(runtime);
    logger.info(
      {
        address: service.address,
        maxEthPerTx: service.getMaxEthPerTxEth(),
        maxEthPerDay: service.getSpendingLimitEth(),
        remainingEth: service.getRemainingEth(),
      },
      "On-chain smart account ready",
    );
    return service;
  }

  static async stop(runtime: IAgentRuntime): Promise<void> {
    const service = runtime.getService(OnchainSmartAccountService.serviceType);
    if (!service) {
      throw new Error("Smart account service not found");
    }
    await service.stop();
  }

  async stop(): Promise<void> {
    logger.info("Stopped on-chain smart account service instance");
  }

  getAllowedAddresses(): HexAddress[] {
    return [...this.displayAllowlist];
  }

  getSpendingLimitEth(): number {
    return weiToEthNumber(this.snapshot.maxEthPerDay);
  }

  getMaxEthPerTxEth(): number {
    return weiToEthNumber(this.snapshot.maxEthPerTx);
  }

  getRemainingEth(): number {
    return weiToEthNumber(
      remainingWei({
        ...this.snapshot,
        now: BigInt(this.nowSeconds()),
      }),
    );
  }

  async submitTransfer(req: TransferRequest): Promise<TransferResult> {
    if (!isEthAddress(req.to)) {
      return { ok: false, reason: "INVALID_ADDRESS" };
    }
    if (!Number.isFinite(req.amountEth) || req.amountEth <= 0) {
      return { ok: false, reason: "OVER_LIMIT" };
    }
    if (!this.reader || !this.submitter || !this.agentPrivateKey) {
      return { ok: false, reason: "TX_FAILED" };
    }

    const to = normalizeAddress(req.to) as Address;
    const valueWei = ethToWei(req.amountEth);

    // No local policy checks: the account enforces the allowlist and the
    // per-tx / daily caps in executeUserOp, and a rejected op is reported from
    // its on-chain revert (RecipientNotAllowed, OverPerTxLimit, OverDailyLimit).

    try {
      const receipt = await submitAgentTransfer({
        reader: this.reader,
        submitter: this.submitter,
        agentPrivateKey: this.agentPrivateKey,
        accountAddress: this.address as Address,
        to,
        valueWei,
      });
      await this.refreshSnapshot();
      if (!receipt.success) {
        return { ok: false, reason: mapRevertToReason(receipt.revertData) };
      }
      const hash = (receipt.transactionHash ??
        receipt.userOpHash) as HexAddress;
      return { ok: true, hash, remainingEth: this.getRemainingEth() };
    } catch (error) {
      logger.error({ error }, "On-chain UserOp submit failed");
      await this.refreshSnapshot().catch(() => undefined);
      return { ok: false, reason: "TX_FAILED" };
    }
  }

  async submitUsdPayment(req: UsdPaymentRequest): Promise<TransferResult> {
    if (!isEthAddress(req.to)) {
      return { ok: false, reason: "INVALID_ADDRESS" };
    }
    if (!Number.isFinite(req.amountUsd) || req.amountUsd <= 0) {
      return { ok: false, reason: "OVER_LIMIT" };
    }
    if (!this.reader || !this.submitter || !this.agentPrivateKey) {
      return { ok: false, reason: "TX_FAILED" };
    }

    const to = normalizeAddress(req.to) as Address;

    try {
      const receipt = await submitAgentUsdPayment({
        reader: this.reader,
        submitter: this.submitter,
        agentPrivateKey: this.agentPrivateKey,
        accountAddress: this.address as Address,
        to,
        usdAmount: usdToAmount8dec(req.amountUsd),
      });
      await this.refreshSnapshot();
      if (!receipt.success) {
        return { ok: false, reason: mapRevertToReason(receipt.revertData) };
      }
      const hash = (receipt.transactionHash ??
        receipt.userOpHash) as HexAddress;
      return { ok: true, hash, remainingEth: this.getRemainingEth() };
    } catch (error) {
      logger.error({ error }, "On-chain USD payment UserOp submit failed");
      await this.refreshSnapshot().catch(() => undefined);
      return { ok: false, reason: "TX_FAILED" };
    }
  }

  private async connect(runtime: IAgentRuntime): Promise<void> {
    const accountAddress = getRuntimeSetting(runtime, "ACCOUNT_ADDRESS");
    const agentKey = getRuntimeSetting(runtime, "AGENT_PRIVATE_KEY");
    const rpcUrl = getRuntimeSetting(runtime, "SEPOLIA_RPC_URL");
    const bundlerUrl = getRuntimeSetting(runtime, "BUNDLER_URL");

    if (!accountAddress || !isEthAddress(accountAddress)) {
      throw new Error("ACCOUNT_ADDRESS is required for on-chain smart account");
    }
    if (!agentKey) {
      throw new Error(
        "AGENT_PRIVATE_KEY is required for on-chain smart account",
      );
    }

    this.address = normalizeAddress(accountAddress);
    this.agentPrivateKey = normalizePrivateKey(agentKey);
    this.displayAllowlist = parseAllowlist(
      getRuntimeSetting(runtime, "SMART_ACCOUNT_ALLOWLIST"),
      [],
    );

    if (!this.reader || !this.submitter) {
      if (!rpcUrl) {
        throw new Error(
          "SEPOLIA_RPC_URL is required for on-chain smart account",
        );
      }
      if (!bundlerUrl) {
        throw new Error("BUNDLER_URL is required for on-chain smart account");
      }
      const publicClient = createPublicRpcClient(rpcUrl);
      this.reader =
        this.reader ??
        createViemAccountReader({
          publicClient,
          accountAddress: this.address as Address,
        });
      this.submitter =
        this.submitter ??
        createBundlerSubmitter({
          bundlerUrl,
          // Opt-in: if the bundler refuses, the agent sends handleOps itself.
          direct:
            process.env.EVAL_DIRECT_HANDLEOPS === "1"
              ? {
                  rpcUrl,
                  agentPrivateKey: this.agentPrivateKey!,
                  beneficiary: process.env.EVAL_BENEFICIARY as Address,
                }
              : undefined,
        });
    }

    await this.refreshSnapshot();
  }

  private async refreshSnapshot(): Promise<void> {
    if (!this.reader) {
      return;
    }
    this.snapshot = await this.reader.readSnapshot();
  }
}

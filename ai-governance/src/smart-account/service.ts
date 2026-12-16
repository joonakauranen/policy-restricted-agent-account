import { Service, type IAgentRuntime, logger } from "@elizaos/core";
import { OnchainSmartAccountService } from "./onchain-service.ts";
import { shouldUseOnchain } from "./settings.ts";
import {
  DEFAULT_ALLOWLIST,
  DEFAULT_ALLOWLIST_SETTING,
  DEFAULT_SMART_ACCOUNT_ADDRESS,
  DEFAULT_SPENDING_LIMIT_ETH,
  SMART_ACCOUNT_SERVICE_TYPE,
  isEthAddress,
  normalizeAddress,
  parseAllowlist,
  parseSpendingLimit,
  settingToString,
  MOCK_ETH_USD_8DEC,
  type HexAddress,
  type SmartAccount,
  type TransferRequest,
  type TransferResult,
  type UsdPaymentRequest,
} from "./types.ts";

export {
  getRuntimeSetting,
  hasOnchainKeys,
  shouldUseOnchain,
} from "./settings.ts";

export class MockSmartAccountService extends Service implements SmartAccount {
  static serviceType = SMART_ACCOUNT_SERVICE_TYPE;
  capabilityDescription =
    "Mock Ethereum smart account with an allowlist and a spending limit";

  address: HexAddress = DEFAULT_SMART_ACCOUNT_ADDRESS;
  private allowed = new Set<string>(DEFAULT_ALLOWLIST);
  private limitEth = DEFAULT_SPENDING_LIMIT_ETH;
  private spentEth = 0;
  private nonce = 0;

  constructor(runtime?: IAgentRuntime) {
    super(runtime);
  }

  static async start(runtime: IAgentRuntime): Promise<MockSmartAccountService> {
    logger.info("Starting mock smart account service");
    const service = new MockSmartAccountService(runtime);
    service.loadPolicy(runtime);
    logger.info(
      {
        address: service.address,
        allowed: service.getAllowedAddresses(),
        limitEth: service.getSpendingLimitEth(),
      },
      "Mock smart account ready",
    );
    return service;
  }

  static async stop(runtime: IAgentRuntime): Promise<void> {
    logger.info("Stopping mock smart account service");
    const service = runtime.getService(MockSmartAccountService.serviceType);
    if (!service) {
      throw new Error("Smart account service not found");
    }
    await service.stop();
  }

  async stop(): Promise<void> {
    logger.info("Stopped mock smart account service instance");
  }

  getAllowedAddresses(): HexAddress[] {
    return [...this.allowed] as HexAddress[];
  }

  getSpendingLimitEth(): number {
    return this.limitEth;
  }

  getMaxEthPerTxEth(): number {
    return this.limitEth;
  }

  getRemainingEth(): number {
    return Math.max(0, this.limitEth - this.spentEth);
  }

  async submitTransfer(req: TransferRequest): Promise<TransferResult> {
    if (!isEthAddress(req.to)) {
      return { ok: false, reason: "INVALID_ADDRESS" };
    }

    const to = normalizeAddress(req.to);
    if (!this.allowed.has(to)) {
      return { ok: false, reason: "NOT_ALLOWED" };
    }

    if (
      !Number.isFinite(req.amountEth) ||
      req.amountEth <= 0 ||
      req.amountEth > this.getRemainingEth()
    ) {
      return { ok: false, reason: "OVER_LIMIT" };
    }

    this.spentEth += req.amountEth;
    this.nonce += 1;
    const hash =
      `0x${this.nonce.toString(16).padStart(8, "0")}${"ab".repeat(28)}` as HexAddress;

    return { ok: true, hash, remainingEth: this.getRemainingEth() };
  }

  async submitUsdPayment(req: UsdPaymentRequest): Promise<TransferResult> {
    if (!isEthAddress(req.to)) {
      return { ok: false, reason: "INVALID_ADDRESS" };
    }
    if (!Number.isFinite(req.amountUsd) || req.amountUsd <= 0) {
      return { ok: false, reason: "OVER_LIMIT" };
    }

    const ethAmount = (Number(req.amountUsd) / Number(MOCK_ETH_USD_8DEC)) * 1e8;
    return this.submitTransfer({ to: req.to, amountEth: ethAmount });
  }

  private loadPolicy(runtime: IAgentRuntime): void {
    this.allowed = new Set(
      parseAllowlist(
        settingToString(runtime.getSetting("SMART_ACCOUNT_ALLOWLIST")) ??
          DEFAULT_ALLOWLIST_SETTING,
      ),
    );
    this.limitEth = parseSpendingLimit(
      settingToString(runtime.getSetting("SMART_ACCOUNT_SPENDING_LIMIT_ETH")),
    );
  }
}

export class SmartAccountService extends Service {
  static serviceType = SMART_ACCOUNT_SERVICE_TYPE;
  capabilityDescription = "Governed Ethereum smart account";

  static async start(runtime: IAgentRuntime): Promise<Service & SmartAccount> {
    if (shouldUseOnchain(runtime)) {
      return OnchainSmartAccountService.start(runtime);
    }
    return MockSmartAccountService.start(runtime);
  }

  static async stop(runtime: IAgentRuntime): Promise<void> {
    const service = runtime.getService(SmartAccountService.serviceType);
    if (!service) {
      throw new Error("Smart account service not found");
    }
    await service.stop();
  }

  async stop(): Promise<void> {
  }
}

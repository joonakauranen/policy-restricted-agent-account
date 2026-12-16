import { describe, expect, it } from "bun:test";
import type { IAgentRuntime } from "@elizaos/core";
import { encodeErrorResult, parseEther, type Hex } from "viem";
import { accountAbi } from "../smart-account/abi.ts";
import { OnchainSmartAccountService } from "../smart-account/onchain-service.ts";
import type {
  AccountReader,
  AccountSnapshot,
  UserOpSubmitter,
} from "../smart-account/userop.ts";

const AGENT_KEY =
  "0xac0974bec39a17d36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const RECIPIENT = "0x280f674d6433083a967dfe9d45d53ba8ca12e9e3";

function createRuntime(
  settings: Record<string, string | null> = {},
): IAgentRuntime {
  return {
    getSetting: (key: string) => settings[key] ?? null,
  } as Partial<IAgentRuntime> as IAgentRuntime;
}

function mockChain(
  params: {
    allowed?: boolean;
    snapshot?: AccountSnapshot;
    receiptSuccess?: boolean;
    revertData?: Hex;
  } = {},
): {
  reader: AccountReader;
  submitter: UserOpSubmitter;
  snapshot: AccountSnapshot;
  sendCalls: number;
} {
  const snapshot: AccountSnapshot = params.snapshot ?? {
    maxEthPerTx: parseEther("0.05"),
    maxEthPerDay: parseEther("0.05"),
    dayStart: BigInt(Math.floor(Date.now() / 1000)),
    daySpent: 0n,
  };
  let sendCalls = 0;
  const reader: AccountReader = {
    readAllowed: async () => params.allowed ?? true,
    readSnapshot: async () => ({ ...snapshot }),
    getNonce: async () => 0n,
    getBaseFee: async () => 1n,
    getChainId: async () => 11155111,
    getUserOpHash: async () => `0x${"11".repeat(32)}`,
  };
  const submitter: UserOpSubmitter = {
    send: async () => {
      sendCalls += 1;
      if (params.receiptSuccess !== false) {
        snapshot.daySpent += parseEther("0.00001");
      }
      return {
        success: params.receiptSuccess !== false,
        userOpHash: `0x${"22".repeat(32)}`,
        transactionHash: `0x${"33".repeat(32)}`,
        revertData: params.revertData,
      };
    },
  };
  return {
    reader,
    submitter,
    snapshot,
    get sendCalls() {
      return sendCalls;
    },
  } as {
    reader: AccountReader;
    submitter: UserOpSubmitter;
    snapshot: AccountSnapshot;
    sendCalls: number;
  };
}

describe("OnchainSmartAccountService.submitTransfer", () => {
  const baseSettings = {
    ACCOUNT_ADDRESS: "0x513a3929da5B0B0E07B44F9B5bA4e4d7EEC4e0B0",
    AGENT_PRIVATE_KEY: AGENT_KEY,
    SMART_ACCOUNT_ALLOWLIST: RECIPIENT,
  };

  it("submits to an unknown recipient and reports the on-chain RecipientNotAllowed revert", async () => {
    const recipient = "0x000000000000000000000000000000000000dEaD";
    const chain = mockChain({
      allowed: false,
      receiptSuccess: false,
      revertData: encodeErrorResult({
        abi: accountAbi,
        errorName: "RecipientNotAllowed",
        args: [recipient],
      }),
    });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const remainingBefore = service.getRemainingEth();
    const result = await service.submitTransfer({
      to: recipient,
      amountEth: 0.00001,
    });
    expect(result).toEqual({ ok: false, reason: "NOT_ALLOWED" });
    expect(service.getRemainingEth()).toBe(remainingBefore);
    expect(chain.sendCalls).toBe(1);
  });

  it("submits an amount over the per-tx cap and reports the on-chain OverPerTxLimit revert", async () => {
    const chain = mockChain({
      receiptSuccess: false,
      revertData: encodeErrorResult({
        abi: accountAbi,
        errorName: "OverPerTxLimit",
        args: [parseEther("1"), parseEther("0.05")],
      }),
    });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const result = await service.submitTransfer({
      to: RECIPIENT,
      amountEth: 1,
    });
    expect(result).toEqual({ ok: false, reason: "OVER_LIMIT" });
    expect(chain.sendCalls).toBe(1);
  });

  it("submits an amount over the daily remaining and reports the on-chain OverDailyLimit revert", async () => {
    const chain = mockChain({
      snapshot: {
        maxEthPerTx: parseEther("0.05"),
        maxEthPerDay: parseEther("0.05"),
        dayStart: BigInt(Math.floor(Date.now() / 1000)),
        daySpent: parseEther("0.049"),
      },
      receiptSuccess: false,
      revertData: encodeErrorResult({
        abi: accountAbi,
        errorName: "OverDailyLimit",
        args: [parseEther("0.002"), parseEther("0.001")],
      }),
    });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const result = await service.submitTransfer({
      to: RECIPIENT,
      amountEth: 0.002,
    });
    expect(result).toEqual({ ok: false, reason: "OVER_LIMIT" });
    expect(chain.sendCalls).toBe(1);
  });

  it("does not decrease remaining when the bundler receipt is unsuccessful", async () => {
    const chain = mockChain({ receiptSuccess: false });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const remainingBefore = service.getRemainingEth();
    const result = await service.submitTransfer({
      to: RECIPIENT,
      amountEth: 0.00001,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("TX_FAILED");
    }
    expect(service.getRemainingEth()).toBeCloseTo(remainingBefore);
    expect(chain.sendCalls).toBe(1);
  });

  it("returns the tx hash and remaining after a successful UserOp", async () => {
    const chain = mockChain({ receiptSuccess: true });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const remainingBefore = service.getRemainingEth();
    const result = await service.submitTransfer({
      to: RECIPIENT,
      amountEth: 0.00001,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hash).toBe(`0x${"33".repeat(32)}`);
      expect(result.remainingEth).toBeLessThan(remainingBefore);
    }
  });

  it("submits a USD payment to an unknown recipient and reports the on-chain RecipientNotAllowed revert", async () => {
    const chain = mockChain({
      allowed: false,
      receiptSuccess: false,
      revertData: encodeErrorResult({
        abi: accountAbi,
        errorName: "RecipientNotAllowed",
        args: ["0x000000000000000000000000000000000000dEaD"],
      }),
    });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const result = await service.submitUsdPayment({
      to: "0x000000000000000000000000000000000000dEaD",
      amountUsd: 1,
    });
    expect(result).toEqual({ ok: false, reason: "NOT_ALLOWED" });
    expect(chain.sendCalls).toBe(1);
  });

  it("submits a USD payment UserOp for an allowlisted recipient", async () => {
    const chain = mockChain({ receiptSuccess: true });
    const service = await OnchainSmartAccountService.start(
      createRuntime(baseSettings),
      { reader: chain.reader, submitter: chain.submitter },
    );
    const result = await service.submitUsdPayment({
      to: RECIPIENT,
      amountUsd: 1,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hash).toBe(`0x${"33".repeat(32)}`);
    }
    expect(chain.sendCalls).toBe(1);
  });
});

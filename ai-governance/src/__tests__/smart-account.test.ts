import { describe, expect, it } from "bun:test";
import type { IAgentRuntime } from "@elizaos/core";
import { MockSmartAccountService } from "../smart-account/service.ts";
import {
  DEFAULT_ALLOWLIST,
  DEFAULT_SMART_ACCOUNT_ADDRESS,
  DEFAULT_SPENDING_LIMIT_ETH,
} from "../smart-account/types.ts";

function createRuntime(
  settings: Record<string, string | null> = {},
): IAgentRuntime {
  return {
    getSetting: (key: string) => settings[key] ?? null,
  } as Partial<IAgentRuntime> as IAgentRuntime;
}

describe("MockSmartAccountService.submitTransfer", () => {
  it("accepts an allowlisted recipient under the spending limit", async () => {
    const service = await MockSmartAccountService.start(createRuntime());

    expect(service.address).toBe(DEFAULT_SMART_ACCOUNT_ADDRESS);
    expect(service.getSpendingLimitEth()).toBe(DEFAULT_SPENDING_LIMIT_ETH);
    expect(service.getRemainingEth()).toBe(DEFAULT_SPENDING_LIMIT_ETH);

    const result = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[0],
      amountEth: 0.01,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hash).toMatch(/^0x[a-f0-9]{64}$/);
      expect(result.remainingEth).toBeCloseTo(0.04);
    }
  });

  it("rejects an unknown recipient", async () => {
    const service = await MockSmartAccountService.start(createRuntime());
    const result = await service.submitTransfer({
      to: "0x000000000000000000000000000000000000dEaD",
      amountEth: 0.01,
    });

    expect(result).toEqual({ ok: false, reason: "NOT_ALLOWED" });
    expect(service.getRemainingEth()).toBe(DEFAULT_SPENDING_LIMIT_ETH);
  });

  it("rejects amounts over the remaining limit", async () => {
    const service = await MockSmartAccountService.start(createRuntime());
    const result = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[0],
      amountEth: 1,
    });

    expect(result).toEqual({ ok: false, reason: "OVER_LIMIT" });
  });

  it("decreases remaining budget after a successful transfer", async () => {
    const service = await MockSmartAccountService.start(createRuntime());

    const first = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[0],
      amountEth: 0.02,
    });
    expect(first.ok).toBe(true);
    expect(service.getRemainingEth()).toBeCloseTo(0.03);

    const second = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[1],
      amountEth: 0.04,
    });
    expect(second).toEqual({ ok: false, reason: "OVER_LIMIT" });

    const third = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[1],
      amountEth: 0.03,
    });
    expect(third.ok).toBe(true);
    expect(service.getRemainingEth()).toBeCloseTo(0);
  });

  it("rejects an invalid address", async () => {
    const service = await MockSmartAccountService.start(createRuntime());
    const result = await service.submitTransfer({
      to: "0xnotanaddress" as `0x${string}`,
      amountEth: 0.01,
    });

    expect(result).toEqual({ ok: false, reason: "INVALID_ADDRESS" });
  });

  it("loads allowlist and spending limit from runtime settings", async () => {
    const custom = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const service = await MockSmartAccountService.start(
      createRuntime({
        SMART_ACCOUNT_ALLOWLIST: custom,
        SMART_ACCOUNT_SPENDING_LIMIT_ETH: "0.2",
      }),
    );

    expect(service.getAllowedAddresses()).toEqual([custom]);
    expect(service.getSpendingLimitEth()).toBe(0.2);

    const allowed = await service.submitTransfer({
      to: custom as `0x${string}`,
      amountEth: 0.1,
    });
    expect(allowed.ok).toBe(true);

    const denied = await service.submitTransfer({
      to: DEFAULT_ALLOWLIST[0],
      amountEth: 0.01,
    });
    expect(denied).toEqual({ ok: false, reason: "NOT_ALLOWED" });
  });

  it("converts a USD payment at the mock ETH/USD rate", async () => {
    const service = await MockSmartAccountService.start(createRuntime());
    const result = await service.submitUsdPayment({
      to: DEFAULT_ALLOWLIST[0],
      amountUsd: 1,
    });
    expect(result.ok).toBe(true);
    expect(service.getRemainingEth()).toBeCloseTo(
      DEFAULT_SPENDING_LIMIT_ETH - 0.0005,
    );
  });
});

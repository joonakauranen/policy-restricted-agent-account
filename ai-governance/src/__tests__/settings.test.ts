import { describe, expect, it } from "bun:test";
import type { IAgentRuntime } from "@elizaos/core";
import {
  shouldUseOnchain,
  SmartAccountService,
} from "../smart-account/service.ts";

function createRuntime(
  settings: Record<string, string | null> = {},
): IAgentRuntime {
  return {
    getSetting: (key: string) => settings[key] ?? null,
  } as Partial<IAgentRuntime> as IAgentRuntime;
}

describe("shouldUseOnchain", () => {
  it("uses mock when SMART_ACCOUNT_MODE=mock", () => {
    expect(
      shouldUseOnchain(
        createRuntime({
          SMART_ACCOUNT_MODE: "mock",
          ACCOUNT_ADDRESS: "0x17B0EbC7364222647086039a3B7a325FaC9C442a",
          AGENT_PRIVATE_KEY: "0x11",
          SEPOLIA_RPC_URL: "http://localhost",
          BUNDLER_URL: "http://localhost",
        }),
      ),
    ).toBe(false);
  });

  it("uses onchain when SMART_ACCOUNT_MODE=onchain", () => {
    expect(
      shouldUseOnchain(createRuntime({ SMART_ACCOUNT_MODE: "onchain" })),
    ).toBe(true);
  });
});

describe("SmartAccountService selector", () => {
  it("starts the mock service in test mode", async () => {
    const service = await SmartAccountService.start(createRuntime());
    expect(service.constructor.name).toBe("MockSmartAccountService");
    expect(service.getSpendingLimitEth()).toBe(0.05);
  });
});

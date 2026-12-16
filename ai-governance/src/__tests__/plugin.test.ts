import { describe, expect, it, spyOn, beforeAll } from "bun:test";
import plugin from "../plugin";
import { logger } from "@elizaos/core";
import { MockSmartAccountService, SmartAccountService } from "../plugin";
import type { IAgentRuntime } from "@elizaos/core";

beforeAll(() => {
  spyOn(logger, "info");
  spyOn(logger, "error");
  spyOn(logger, "warn");
  spyOn(logger, "debug");
});

function createRuntime(): IAgentRuntime & {
  registerService: (type: string, service: unknown) => void;
} {
  const services = new Map<string, unknown>();

  return {
    character: {
      name: "Test Character",
      system: "You are a helpful assistant for testing.",
      plugins: [],
      settings: {},
    },
    getSetting: (_key: string) => null,
    getService: (serviceType: string) => services.get(serviceType) ?? null,
    registerService: (serviceType: string, service: unknown) => {
      services.set(serviceType, service);
    },
  } as unknown as IAgentRuntime & {
    registerService: (type: string, service: unknown) => void;
  };
}

describe("Plugin Configuration", () => {
  it("should have correct plugin metadata", () => {
    expect(plugin.name).toBe("smart-account");
    expect(plugin.description).toContain("smart account");
    expect(plugin.config).toBeDefined();
    expect(plugin.config).toHaveProperty("SMART_ACCOUNT_ALLOWLIST");
    expect(plugin.config).toHaveProperty("SMART_ACCOUNT_SPENDING_LIMIT_ETH");
  });

  it("should expose the transfer action and provider", () => {
    expect(
      plugin.actions?.some((action) => action.name === "TRANSFER_ETH"),
    ).toBe(true);
    expect(plugin.actions?.some((action) => action.name === "PAY_USD")).toBe(
      true,
    );
    expect(
      plugin.providers?.some((provider) => provider.name === "SMART_ACCOUNT"),
    ).toBe(true);
    expect(plugin.services).toContain(SmartAccountService);
  });

  it("should initialize with empty config", async () => {
    const runtime = createRuntime();
    await plugin.init?.({}, runtime);
  });

  it("should initialize with allowlist and spending limit", async () => {
    const originalAllowlist = process.env.SMART_ACCOUNT_ALLOWLIST;
    const originalLimit = process.env.SMART_ACCOUNT_SPENDING_LIMIT_ETH;

    try {
      const runtime = createRuntime();
      await plugin.init?.(
        {
          SMART_ACCOUNT_ALLOWLIST: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          SMART_ACCOUNT_SPENDING_LIMIT_ETH: "0.1",
        },
        runtime,
      );
      expect(process.env.SMART_ACCOUNT_ALLOWLIST).toBe(
        "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      );
      expect(process.env.SMART_ACCOUNT_SPENDING_LIMIT_ETH).toBe("0.1");
    } finally {
      process.env.SMART_ACCOUNT_ALLOWLIST = originalAllowlist;
      process.env.SMART_ACCOUNT_SPENDING_LIMIT_ETH = originalLimit;
    }
  });
});

describe("MockSmartAccountService lifecycle", () => {
  it("should start the service", async () => {
    const runtime = createRuntime();
    const startResult = await MockSmartAccountService.start(runtime);

    expect(startResult).toBeDefined();
    expect(startResult.constructor.name).toBe("MockSmartAccountService");
    expect(typeof startResult.stop).toBe("function");
  });

  it("should stop a registered service", async () => {
    const runtime = createRuntime();
    const service = await MockSmartAccountService.start(runtime);
    runtime.registerService(MockSmartAccountService.serviceType, service);

    const stopSpy = spyOn(service, "stop");
    await MockSmartAccountService.stop(runtime);
    expect(stopSpy).toHaveBeenCalled();
  });

  it("should throw when stopping a missing service", async () => {
    const runtime = createRuntime();
    await expect(MockSmartAccountService.stop(runtime)).rejects.toThrow(
      "Smart account service not found",
    );
  });
});

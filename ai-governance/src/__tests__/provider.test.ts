import { describe, expect, it } from "bun:test";
import plugin from "../plugin";
import type { IAgentRuntime, Memory, Provider, State } from "@elizaos/core";
import { v4 as uuidv4 } from "uuid";
import { MockSmartAccountService } from "../plugin";
import {
  DEFAULT_ALLOWLIST,
  DEFAULT_SMART_ACCOUNT_ADDRESS,
  DEFAULT_SPENDING_LIMIT_ETH,
} from "../smart-account/types.ts";

const smartAccountProvider = plugin.providers?.find(
  (provider) => provider.name === "SMART_ACCOUNT",
);

function createMemory(): Memory {
  return {
    id: uuidv4(),
    entityId: uuidv4(),
    roomId: uuidv4(),
    content: { text: "What is my spending limit?", source: "test" },
  } as Memory;
}

const emptyState = { values: {}, data: {}, text: "" } as State;

async function runtimeWithAccount(): Promise<IAgentRuntime> {
  const base = {
    getSetting: (_key: string) => null,
    getService: (_serviceType: string) => null as unknown,
  };
  const service = await MockSmartAccountService.start(base as IAgentRuntime);
  return {
    ...base,
    getService: (serviceType: string) =>
      serviceType === MockSmartAccountService.serviceType ? service : null,
  } as unknown as IAgentRuntime;
}

describe("Provider Tests", () => {
  describe("SMART_ACCOUNT", () => {
    it("should exist in the plugin", () => {
      expect(plugin.providers).toBeDefined();
      expect(smartAccountProvider).toBeDefined();
    });

    it("should return policy data when the service is connected", async () => {
      if (!smartAccountProvider) {
        throw new Error("SMART_ACCOUNT provider missing");
      }

      const result = await smartAccountProvider.get(
        await runtimeWithAccount(),
        createMemory(),
        emptyState,
      );

      expect(result.text).toContain(DEFAULT_SMART_ACCOUNT_ADDRESS);
      expect(result.text).toContain("Allowed recipients");
      expect(result.text).toContain("Mode: mock");
      expect(result.text).toContain(String(DEFAULT_SPENDING_LIMIT_ETH));
      expect(result.text).toContain("TRANSFER_ETH");
      expect(result.values?.smartAccount).toBe(DEFAULT_SMART_ACCOUNT_ADDRESS);
      expect(result.values?.mode).toBe("mock");
      expect(result.data?.allowed).toEqual(DEFAULT_ALLOWLIST);
    });

    it("should report when no account is connected", async () => {
      if (!smartAccountProvider) {
        throw new Error("SMART_ACCOUNT provider missing");
      }

      const runtime = {
        getService: () => null,
      } as unknown as IAgentRuntime;

      const result = await smartAccountProvider.get(
        runtime,
        createMemory(),
        emptyState,
      );
      expect(result.text).toContain("No smart account is connected");
    });
  });

});

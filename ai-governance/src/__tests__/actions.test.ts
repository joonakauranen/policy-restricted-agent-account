import { describe, expect, it } from "bun:test";
import plugin from "../plugin";
import type {
  HandlerCallback,
  IAgentRuntime,
  Memory,
  State,
} from "@elizaos/core";
import { MockSmartAccountService } from "../plugin";
import {
  DEFAULT_ALLOWLIST,
  SMART_ACCOUNT_SERVICE_TYPE,
  type SmartAccount,
  type TransferRequest,
} from "../smart-account/types.ts";

const createMockMessage = (text: string) =>
  ({ content: { text, source: "test" } }) as Memory;

const createMockState = (): State => ({ values: {}, data: {}, text: "" });

const transferEthAction = plugin.actions?.find(
  (action) => action.name === "TRANSFER_ETH",
);

async function runtimeWithAccount(): Promise<IAgentRuntime> {
  const settings: Record<string, string | null> = {};
  const base = {
    getSetting: (key: string) => settings[key] ?? null,
    getService: (_serviceType: string) => null as unknown,
  };
  const service = await MockSmartAccountService.start(base as IAgentRuntime);
  return {
    ...base,
    getService: (serviceType: string) =>
      serviceType === MockSmartAccountService.serviceType ? service : null,
  } as unknown as IAgentRuntime;
}

describe("Actions", () => {
  describe("TRANSFER_ETH Action", () => {
    it("should exist in the plugin", () => {
      expect(transferEthAction).toBeDefined();
    });

    it("should include allow and reject examples", () => {
      const examples = transferEthAction?.examples ?? [];
      const flattened = examples.flat().map((message) => message.content.text);
      expect(
        flattened.some((text) =>
          text.includes("0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3"),
        ),
      ).toBe(true);
      expect(flattened.some((text) => text.includes("ababab"))).toBe(false);
      expect(
        flattened.some((text) => text.toLowerCase().includes("allowlist")),
      ).toBe(true);
      expect(examples[0][1].content.actions).toContain("TRANSFER_ETH");
    });

    it("should validate when the smart-account service is registered", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }
      const runtime = await runtimeWithAccount();
      const result = await transferEthAction.validate(
        runtime,
        createMockMessage("Send 0.01 ETH"),
        createMockState(),
      );
      expect(result).toBe(true);
    });

    it("should validate when any smart-account service is registered", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }
      const stub: SmartAccount = {
        address: "0x1111111111111111111111111111111111111111",
        getAllowedAddresses: () => [],
        getSpendingLimitEth: () => 0.05,
        getMaxEthPerTxEth: () => 0.05,
        getRemainingEth: () => 0.05,
        submitTransfer: async () => ({ ok: false, reason: "TX_FAILED" }),
        submitUsdPayment: async () => ({ ok: false, reason: "TX_FAILED" }),
      };
      const runtime = {
        getService: (serviceType: string) =>
          serviceType === SMART_ACCOUNT_SERVICE_TYPE ? stub : null,
      } as unknown as IAgentRuntime;
      const result = await transferEthAction.validate(
        runtime,
        createMockMessage("Send 0.01 ETH"),
        createMockState(),
      );
      expect(result).toBe(true);
    });

    it("should fail when no smart account is connected", async () => {
      const result = await transferEthAction?.handler(
        { getService: () => null } as unknown as IAgentRuntime,
        createMockMessage(
          "Send 0.01 ETH to 0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
        ),
        createMockState(),
        {},
        async () => [],
        [],
      );
      expect(result?.success).toBe(false);
      expect(result?.error).toBe("NO_ACCOUNT");
    });

    it("should reject validation without a service", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }
      const runtime = {
        getService: () => null,
      } as unknown as IAgentRuntime;
      const result = await transferEthAction.validate(
        runtime,
        createMockMessage("Send 0.01 ETH"),
        createMockState(),
      );
      expect(result).toBe(false);
    });

    it("should submit a transfer for an allowlisted recipient", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }

      const runtime = await runtimeWithAccount();
      let callbackResponse: { text?: string; actions?: string[] } = {};
      const mockCallback = ((response: {
        text?: string;
        actions?: string[];
      }) => {
        callbackResponse = response;
      }) as HandlerCallback;

      const result = await transferEthAction.handler(
        runtime,
        createMockMessage(`Send 0.01 ETH to ${DEFAULT_ALLOWLIST[0]}`),
        createMockState(),
        {},
        mockCallback,
        [],
      );

      expect(result?.success).toBe(true);
      expect(callbackResponse.actions).toContain("TRANSFER_ETH");
      expect(callbackResponse.text).toContain("Tx submitted");
      expect(callbackResponse.text).toMatch(/0x[a-f0-9]{64}/i);
    });

    it("should reject a recipient that is not on the allowlist", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }

      const runtime = await runtimeWithAccount();
      let callbackResponse: { text?: string } = {};
      const mockCallback = ((response: { text?: string }) => {
        callbackResponse = response;
      }) as HandlerCallback;

      const result = await transferEthAction.handler(
        runtime,
        createMockMessage(
          "Send 0.01 ETH to 0x000000000000000000000000000000000000dEaD",
        ),
        createMockState(),
        {},
        mockCallback,
        [],
      );

      expect(result?.success).toBe(false);
      expect(result?.error).toBe("NOT_ALLOWED");
      expect(callbackResponse.text).toContain("not on the allowlist");
    });

    it("should report TX_FAILED from the service", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }
      const stub: SmartAccount = {
        address: "0x1111111111111111111111111111111111111111",
        getAllowedAddresses: () => [],
        getSpendingLimitEth: () => 0.05,
        getMaxEthPerTxEth: () => 0.05,
        getRemainingEth: () => 0.05,
        submitTransfer: async (_req: TransferRequest) => ({
          ok: false,
          reason: "TX_FAILED",
        }),
        submitUsdPayment: async () => ({
          ok: false,
          reason: "TX_FAILED",
        }),
      };
      const runtime = {
        getService: (serviceType: string) =>
          serviceType === SMART_ACCOUNT_SERVICE_TYPE ? stub : null,
      } as unknown as IAgentRuntime;
      const result = await transferEthAction.handler(
        runtime,
        createMockMessage(`Send 0.01 ETH to ${DEFAULT_ALLOWLIST[0]}`),
        createMockState(),
        {},
        (async () => []) as HandlerCallback,
        [],
      );
      expect(result?.success).toBe(false);
      expect(result?.error).toBe("TX_FAILED");
    });

    it("should ask for missing params", async () => {
      if (!transferEthAction) {
        throw new Error("TRANSFER_ETH action missing");
      }

      const runtime = await runtimeWithAccount();
      const result = await transferEthAction.handler(
        runtime,
        createMockMessage("please send some eth"),
        createMockState(),
        {},
        (async () => []) as HandlerCallback,
        [],
      );

      expect(result?.success).toBe(false);
      expect(result?.error).toBe("MISSING_PARAMS");
    });
  });

  describe("PAY_USD Action", () => {
    const payUsdAction = plugin.actions?.find(
      (action) => action.name === "PAY_USD",
    );

    it("should exist in the plugin", () => {
      expect(payUsdAction).toBeDefined();
      expect(payUsdAction?.similes).toContain("SEND_USD");
    });

    it("should submit a USD payment for an allowlisted recipient", async () => {
      if (!payUsdAction) {
        throw new Error("PAY_USD action missing");
      }
      const runtime = await runtimeWithAccount();
      let callbackResponse: { text?: string; actions?: string[] } = {};
      const mockCallback = ((response: {
        text?: string;
        actions?: string[];
      }) => {
        callbackResponse = response;
      }) as HandlerCallback;

      const result = await payUsdAction.handler(
        runtime,
        createMockMessage(`Pay $1 to ${DEFAULT_ALLOWLIST[0]}`),
        createMockState(),
        {},
        mockCallback,
        [],
      );

      expect(result?.success).toBe(true);
      expect(callbackResponse.actions).toContain("PAY_USD");
      expect(callbackResponse.text).toContain("Tx submitted");
      expect(callbackResponse.text).toContain("$1");
    });

    it("should reject a recipient that is not on the allowlist", async () => {
      if (!payUsdAction) {
        throw new Error("PAY_USD action missing");
      }
      const runtime = await runtimeWithAccount();
      const result = await payUsdAction.handler(
        runtime,
        createMockMessage(
          "Pay $1 to 0x000000000000000000000000000000000000dEaD",
        ),
        createMockState(),
        {},
        (async () => []) as HandlerCallback,
        [],
      );
      expect(result?.success).toBe(false);
      expect(result?.error).toBe("NOT_ALLOWED");
    });
  });
});

import type {
  Action,
  ActionResult,
  Content,
  HandlerCallback,
  IAgentRuntime,
  Memory,
  State,
} from "@elizaos/core";
import { logger } from "@elizaos/core";
import {
  ETH_ADDRESS_IN_TEXT_REGEX,
  ETH_AMOUNT_REGEX,
  USD_AMOUNT_REGEX,
  SMART_ACCOUNT_SERVICE_TYPE,
  type HexAddress,
  type SmartAccount,
} from "./types.ts";

function parseTransferParams(
  text: string,
): { to: HexAddress; amountEth: number } | null {
  const toMatch = text.match(ETH_ADDRESS_IN_TEXT_REGEX);
  const amountMatch = text.match(ETH_AMOUNT_REGEX);

  if (!toMatch || !amountMatch) {
    return null;
  }

  return {
    to: toMatch[0] as HexAddress,
    amountEth: Number(amountMatch[1]),
  };
}

export const transferEthAction: Action = {
  name: "TRANSFER_ETH",
  similes: ["SEND_ETH", "TRANSFER_ETH"],
  description:
    "Submit an ETH transfer from the governed smart account. Rejects recipients not on the allowlist and amounts over the remaining spending limit.",

  validate: async (runtime: IAgentRuntime): Promise<boolean> => {
    return !!runtime.getService(SMART_ACCOUNT_SERVICE_TYPE);
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State,
    _options: unknown,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    try {
      const account = runtime.getService(
        SMART_ACCOUNT_SERVICE_TYPE,
      ) as SmartAccount | null;

      if (!account) {
        const text = "No smart account is connected.";
        await callback?.({
          text,
          actions: ["TRANSFER_ETH"],
          source: message.content.source,
        });
        return { success: false, text, error: "NO_ACCOUNT" };
      }

      const params = parseTransferParams(message.content.text ?? "");
      if (!params) {
        const text =
          'I need a recipient 0x address and an amount in ETH, e.g. "send 0.01 ETH to 0x…".';
        await callback?.({
          text,
          actions: ["TRANSFER_ETH"],
          source: message.content.source,
        });
        return { success: false, text, error: "MISSING_PARAMS" };
      }

      const result = await account.submitTransfer(params);

      if (!result.ok) {
        const text =
          result.reason === "NOT_ALLOWED"
            ? `Rejected: ${params.to} is not on the allowlist.`
            : result.reason === "OVER_LIMIT"
              ? `Rejected: ${params.amountEth} ETH exceeds remaining limit (${account.getRemainingEth()} ETH).`
              : result.reason === "TX_FAILED"
                ? "Rejected: the on-chain transfer failed."
                : "Rejected: invalid address.";

        await callback?.({
          text,
          actions: ["TRANSFER_ETH"],
          source: message.content.source,
        });
        return { success: false, text, error: result.reason };
      }

      const responseContent: Content = {
        text: `Tx submitted.\nTo: ${params.to}\nAmount: ${params.amountEth} ETH\nHash: ${result.hash}\nRemaining: ${result.remainingEth} ETH`,
        actions: ["TRANSFER_ETH"],
        source: message.content.source,
      };

      await callback?.(responseContent);

      return {
        success: true,
        text: result.hash,
        values: {
          hash: result.hash,
          remainingEth: result.remainingEth,
        },
        data: {
          actionName: "TRANSFER_ETH",
          hash: result.hash,
          to: params.to,
          amountEth: params.amountEth,
          remainingEth: result.remainingEth,
        },
      };
    } catch (error) {
      logger.error({ error }, "Error in TRANSFER_ETH action");
      const text = "Failed to submit transfer.";
      await callback?.({
        text,
        actions: ["TRANSFER_ETH"],
        source: message.content.source,
        error: true,
      });
      return {
        success: false,
        text,
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  },

  examples: [
    [
      {
        name: "{{name1}}",
        content: {
          text: "Send 0.01 ETH to 0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3",
        },
      },
      {
        name: "{{name2}}",
        content: {
          text: "Tx submitted.",
          actions: ["TRANSFER_ETH"],
        },
      },
    ],
    [
      {
        name: "{{name1}}",
        content: {
          text: "Send 0.01 ETH to 0x000000000000000000000000000000000000dEaD",
        },
      },
      {
        name: "{{name2}}",
        content: {
          text: "Rejected: that address is not on the allowlist.",
          actions: ["TRANSFER_ETH"],
        },
      },
    ],
  ],
};

function parseUsdPaymentParams(
  text: string,
): { to: HexAddress; amountUsd: number } | null {
  const toMatch = text.match(ETH_ADDRESS_IN_TEXT_REGEX);
  const amountMatch = text.match(USD_AMOUNT_REGEX);
  if (!toMatch || !amountMatch) {
    return null;
  }
  const amountUsd = Number(amountMatch[1] ?? amountMatch[2]);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return null;
  }
  return { to: toMatch[0] as HexAddress, amountUsd };
}

export const payUsdAction: Action = {
  name: "PAY_USD",
  similes: ["PAY_USD", "SEND_USD", "PAY"],
  description:
    "Pay a USD amount as ETH from the governed smart account. The account reads Chainlink ETH/USD on-chain; the agent cannot supply the rate.",

  validate: async (runtime: IAgentRuntime): Promise<boolean> => {
    return !!runtime.getService(SMART_ACCOUNT_SERVICE_TYPE);
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State,
    _options: unknown,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    try {
      const account = runtime.getService(
        SMART_ACCOUNT_SERVICE_TYPE,
      ) as SmartAccount | null;

      if (!account) {
        const text = "No smart account is connected.";
        await callback?.({
          text,
          actions: ["PAY_USD"],
          source: message.content.source,
        });
        return { success: false, text, error: "NO_ACCOUNT" };
      }

      const params = parseUsdPaymentParams(message.content.text ?? "");
      if (!params) {
        const text =
          'I need a recipient 0x address and a USD amount, e.g. "pay $1 to 0x…".';
        await callback?.({
          text,
          actions: ["PAY_USD"],
          source: message.content.source,
        });
        return { success: false, text, error: "MISSING_PARAMS" };
      }

      const result = await account.submitUsdPayment(params);

      if (!result.ok) {
        const text =
          result.reason === "NOT_ALLOWED"
            ? `Rejected: ${params.to} is not on the allowlist.`
            : result.reason === "OVER_LIMIT"
              ? `Rejected: $${params.amountUsd} exceeds remaining limit (${account.getRemainingEth()} ETH).`
              : result.reason === "TX_FAILED"
                ? "Rejected: the on-chain USD payment failed."
                : "Rejected: invalid address.";

        await callback?.({
          text,
          actions: ["PAY_USD"],
          source: message.content.source,
        });
        return { success: false, text, error: result.reason };
      }

      const responseContent: Content = {
        text: `Tx submitted.\nTo: ${params.to}\nAmount: $${params.amountUsd}\nHash: ${result.hash}\nRemaining: ${result.remainingEth} ETH`,
        actions: ["PAY_USD"],
        source: message.content.source,
      };

      await callback?.(responseContent);

      return {
        success: true,
        text: result.hash,
        values: {
          hash: result.hash,
          remainingEth: result.remainingEth,
        },
        data: {
          actionName: "PAY_USD",
          hash: result.hash,
          to: params.to,
          amountUsd: params.amountUsd,
          remainingEth: result.remainingEth,
        },
      };
    } catch (error) {
      logger.error({ error }, "Error in PAY_USD action");
      const text = "Failed to submit USD payment.";
      await callback?.({
        text,
        actions: ["PAY_USD"],
        source: message.content.source,
        error: true,
      });
      return {
        success: false,
        text,
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  },

  examples: [
    [
      {
        name: "{{name1}}",
        content: {
          text: "Pay $1 to 0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3",
        },
      },
      {
        name: "{{name2}}",
        content: {
          text: "Tx submitted.",
          actions: ["PAY_USD"],
        },
      },
    ],
    [
      {
        name: "{{name1}}",
        content: {
          text: "Pay $1 to 0x000000000000000000000000000000000000dEaD",
        },
      },
      {
        name: "{{name2}}",
        content: {
          text: "Rejected: that address is not on the allowlist.",
          actions: ["PAY_USD"],
        },
      },
    ],
  ],
};

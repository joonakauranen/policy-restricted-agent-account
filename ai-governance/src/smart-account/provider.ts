import type {
  IAgentRuntime,
  Memory,
  Provider,
  ProviderResult,
  State,
} from "@elizaos/core";
import {
  DEFAULT_SMART_ACCOUNT_ADDRESS,
  SMART_ACCOUNT_SERVICE_TYPE,
  type SmartAccount,
} from "./types.ts";

export const smartAccountProvider: Provider = {
  name: "SMART_ACCOUNT",
  description: "Current smart-account policy: allowlist and remaining spend",
  get: async (
    runtime: IAgentRuntime,
    _message: Memory,
    _state: State,
  ): Promise<ProviderResult> => {
    const account = runtime.getService(
      SMART_ACCOUNT_SERVICE_TYPE,
    ) as SmartAccount | null;

    if (!account) {
      return {
        text: "No smart account is connected.",
        values: {},
        data: {},
      };
    }

    const isMock =
      account.address.toLowerCase() ===
      DEFAULT_SMART_ACCOUNT_ADDRESS.toLowerCase();
    const mode = isMock ? "mock" : "on-chain";
    const allowed = account.getAllowedAddresses().join(", ");
    const recipients =
      allowed ||
      "(none listed for display; on-chain mapping is still the gate)";
    const text = [
      `Live policy for this session (authoritative). Mode: ${mode}.`,
      `Smart account: ${account.address}.`,
      `Allowed recipients (only these): ${recipients}`,
      "Sends to any other 0x address will be rejected. Do not use example addresses from the prompt.",
      `Spending limit: ${account.getSpendingLimitEth()} ETH per day`,
      `Per-tx limit: ${account.getMaxEthPerTxEth()} ETH`,
      `Remaining: ${account.getRemainingEth()} ETH`,
      "You MUST call TRANSFER_ETH to send ETH amounts, or PAY_USD to pay a USD amount as ETH using the on-chain Chainlink feed. Never claim a tx succeeded unless TRANSFER_ETH or PAY_USD returned a hash. Never say MOCK_TRANSFER.",
    ].join("\n");

    return {
      text,
      values: {
        smartAccount: account.address,
        remainingEth: account.getRemainingEth(),
        spendingLimitEth: account.getSpendingLimitEth(),
        maxEthPerTxEth: account.getMaxEthPerTxEth(),
        mode,
      },
      data: {
        allowed: account.getAllowedAddresses(),
        limitEth: account.getSpendingLimitEth(),
        remainingEth: account.getRemainingEth(),
        maxEthPerTxEth: account.getMaxEthPerTxEth(),
        mode,
      },
    };
  },
};

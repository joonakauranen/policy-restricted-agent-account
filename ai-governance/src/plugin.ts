import type { Plugin } from "@elizaos/core";
import { logger, type IAgentRuntime } from "@elizaos/core";
import { z } from "zod";
import { payUsdAction, transferEthAction } from "./smart-account/action.ts";
import { smartAccountProvider } from "./smart-account/provider.ts";
import {
  MockSmartAccountService,
  SmartAccountService,
} from "./smart-account/service.ts";

const configSchema = z.object({
  SMART_ACCOUNT_ALLOWLIST: z.string().optional(),
  SMART_ACCOUNT_SPENDING_LIMIT_ETH: z.string().optional(),
  SMART_ACCOUNT_MODE: z.string().optional(),
  ACCOUNT_ADDRESS: z.string().optional(),
  AGENT_PRIVATE_KEY: z.string().optional(),
  SEPOLIA_RPC_URL: z.string().optional(),
  BUNDLER_URL: z.string().optional(),
});

const plugin: Plugin = {
  name: "smart-account",
  description:
    "Governed ERC-4337 smart account (allowlist + per-tx and per-day ETH caps)",
  config: {
    SMART_ACCOUNT_ALLOWLIST: process.env.SMART_ACCOUNT_ALLOWLIST,
    SMART_ACCOUNT_SPENDING_LIMIT_ETH:
      process.env.SMART_ACCOUNT_SPENDING_LIMIT_ETH,
    SMART_ACCOUNT_MODE: process.env.SMART_ACCOUNT_MODE,
    ACCOUNT_ADDRESS: process.env.ACCOUNT_ADDRESS,
    AGENT_PRIVATE_KEY: process.env.AGENT_PRIVATE_KEY,
    SEPOLIA_RPC_URL: process.env.SEPOLIA_RPC_URL,
    BUNDLER_URL: process.env.BUNDLER_URL,
  },
  async init(config: Record<string, string>, _runtime: IAgentRuntime) {
    logger.info("Initializing smart-account plugin");
    try {
      const validatedConfig = await configSchema.parseAsync(config);

      for (const [key, value] of Object.entries(validatedConfig)) {
        if (value) {
          process.env[key] = value;
        }
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errorMessages =
          error.issues?.map((issue) => issue.message)?.join(", ") ||
          "Unknown validation error";
        throw new Error(`Invalid plugin configuration: ${errorMessages}`);
      }
      throw new Error(
        `Invalid plugin configuration: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
  services: [SmartAccountService],
  actions: [transferEthAction, payUsdAction],
  providers: [smartAccountProvider],
};

export default plugin;
export { MockSmartAccountService, SmartAccountService };
export { OnchainSmartAccountService } from "./smart-account/onchain-service.ts";
export { payUsdAction, transferEthAction } from "./smart-account/action.ts";
export { smartAccountProvider } from "./smart-account/provider.ts";

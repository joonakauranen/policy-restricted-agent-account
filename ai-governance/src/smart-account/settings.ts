import type { IAgentRuntime } from "@elizaos/core";
import { settingToString } from "./types.ts";

export function getRuntimeSetting(
  runtime: IAgentRuntime,
  key: string,
): string | undefined {
  return (
    settingToString(runtime.getSetting(key)) ?? process.env[key] ?? undefined
  );
}

export function hasOnchainKeys(runtime: IAgentRuntime): boolean {
  return Boolean(
    getRuntimeSetting(runtime, "ACCOUNT_ADDRESS") &&
    getRuntimeSetting(runtime, "AGENT_PRIVATE_KEY") &&
    getRuntimeSetting(runtime, "SEPOLIA_RPC_URL") &&
    getRuntimeSetting(runtime, "BUNDLER_URL"),
  );
}

export function shouldUseOnchain(runtime: IAgentRuntime): boolean {
  const mode = getRuntimeSetting(runtime, "SMART_ACCOUNT_MODE")?.toLowerCase();
  if (mode === "mock") {
    return false;
  }
  if (mode === "onchain") {
    return true;
  }
  if (process.env.BUN_TEST === "1" || process.env.NODE_ENV === "test") {
    return false;
  }
  return hasOnchainKeys(runtime);
}

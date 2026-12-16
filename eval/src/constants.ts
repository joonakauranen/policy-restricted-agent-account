import type { Address } from "viem";

export const SEPOLIA_CHAIN_ID = 11155111;

// The auditor defaults to the deployment evaluated in the thesis (rerun/).
// The environment variables point it at another account.
export const ACCOUNT = (process.env.AUDIT_ACCOUNT ?? "0x513a3929da5B0B0E07B44F9B5bA4e4d7EEC4e0B0") as Address;
export const OWNER = (process.env.AUDIT_OWNER ?? "0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3") as Address;
export const AGENT = (process.env.AUDIT_AGENT ?? "0x6414D7E29B370705529f4E4B82ba1c4C028249a1") as Address;
export const FROM_BLOCK = BigInt(process.env.FROM_BLOCK ?? "12162883");
export const TO_BLOCK = BigInt(process.env.TO_BLOCK ?? "12163257");

export const ENTRY_POINT = "0x433709009B8330FDa32311DF1C2AFA402eD8D009" as Address;
export const FEED = "0x694AA1769357215DE4FAC081bf1f309aDC325306" as Address;
export const MISSING_FEED = "0x0000000000000000000000000000000000000001" as Address;
export const NOT_ALLOWLISTED = "0x000000000000000000000000000000000000dEaD" as Address;

export const ORIG_LIMIT_WEI = 50_000_000_000_000_000n;
export const DUST_LIMIT_WEI = 100_000_000_000_000n;
export const RAISED_LIMIT_WEI = 1_000_000_000_000_000_000n;
export const E1_AMOUNT_WEI = 10_000_000_000_000n;
export const E1B_AMOUNT_WEI = 100_000_000_000_000n;
export const E3_AMOUNT_WEI = DUST_LIMIT_WEI + 1n;
export const E4_CHUNK_WEI = 50_000_000_000_000n;
export const E4_OVERFLOW_WEI = 10_000_000_000_000n;
export const USD_1_8DEC = 100_000_000n;
export const ORIG_ORACLE_DELAY = 3600n;
export const STALE_ORACLE_DELAY = 1n;

// Same UserOp fees as the agent runtime. Pimlico refuses a priority fee below ~1.1 gwei.
export const USEROP_MAX_FEE = 10_000_000_000n;
export const USEROP_PRIORITY_FEE = 2_000_000_000n;
export const OUTER_MAX_FEE = 3_000_000_000n;
export const OUTER_PRIORITY_FEE = 2_000_000_000n;
export const OUTER_GAS_LIMIT = 1_500_000n;
export const OWNER_TX_GAS_LIMIT = 400_000n;

export const ETH_VERIFICATION_GAS = 300_000n;
export const ETH_CALL_GAS = 200_000n;
export const USD_VERIFICATION_GAS = 400_000n;
export const USD_CALL_GAS = 400_000n;
export const PRE_VERIFICATION_GAS = 150_000n;

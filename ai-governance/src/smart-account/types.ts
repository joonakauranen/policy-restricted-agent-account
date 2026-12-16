export type HexAddress = `0x${string}`;

export type TransferRequest = {
  to: HexAddress;
  amountEth: number;
};

export type UsdPaymentRequest = {
  to: HexAddress;
  amountUsd: number;
};

export type TransferRejectReason =
  "NOT_ALLOWED" | "OVER_LIMIT" | "INVALID_ADDRESS" | "TX_FAILED";

export type TransferResult =
  | { ok: true; hash: HexAddress; remainingEth: number }
  | { ok: false; reason: TransferRejectReason };

export interface SmartAccount {
  address: HexAddress;
  getAllowedAddresses(): HexAddress[];
  getSpendingLimitEth(): number;
  getMaxEthPerTxEth(): number;
  getRemainingEth(): number;
  submitTransfer(req: TransferRequest): Promise<TransferResult>;
  submitUsdPayment(req: UsdPaymentRequest): Promise<TransferResult>;
}

export const SMART_ACCOUNT_SERVICE_TYPE = "smart-account";

export const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
export const ETH_ADDRESS_IN_TEXT_REGEX = /0x[a-fA-F0-9]{40}/;
export const ETH_AMOUNT_REGEX = /(\d+(?:\.\d+)?)\s*ETH/i;
export const USD_AMOUNT_REGEX = /\$(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*USD/i;

export const USD_DECIMALS = 8;

export const MOCK_ETH_USD_8DEC = 2000n * 10n ** BigInt(USD_DECIMALS);

export const DEFAULT_SMART_ACCOUNT_ADDRESS =
  "0x1111111111111111111111111111111111111111" as HexAddress;

export const DEFAULT_ALLOWLIST: HexAddress[] = [
  "0x742d35cc6634c0532925a3b844bc454e4438f44e",
  "0xde709f2102306220921060314715629080e2fb77",
];

export const DEFAULT_SPENDING_LIMIT_ETH = 0.05;

export const DEFAULT_ALLOWLIST_SETTING = [
  "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  "0xde709f2102306220921060314715629080e2fb77",
].join(",");

export const CANONICAL_ENTRY_POINT =
  "0x433709009B8330FDa32311DF1C2AFA402eD8D009" as HexAddress;

export const SEPOLIA_OWNER_ADDRESS =
  "0x280f674D6433083a967dfE9d45D53bA8Ca12e9e3" as HexAddress;

export const SEPOLIA_CHAIN_ID = 11155111;

export const DAY_SECONDS = 86400n;

export function isEthAddress(value: string): value is HexAddress {
  return ETH_ADDRESS_REGEX.test(value);
}

export function normalizeAddress(value: string): HexAddress {
  return value.toLowerCase() as HexAddress;
}

export function settingToString(
  value: string | boolean | number | null | undefined,
): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return String(value);
}

export function parseAllowlist(
  raw: string | null | undefined,
  fallback: HexAddress[] = DEFAULT_ALLOWLIST,
): HexAddress[] {
  if (!raw?.trim()) {
    return [...fallback];
  }

  const parsed = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .filter(isEthAddress)
    .map(normalizeAddress);

  return parsed.length > 0 ? parsed : [...fallback];
}

export function parseSpendingLimit(
  raw: string | null | undefined,
  fallback = DEFAULT_SPENDING_LIMIT_ETH,
): number {
  if (!raw?.trim()) {
    return fallback;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }

  return parsed;
}

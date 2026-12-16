import { DAY_SECONDS } from "./types.ts";

export type DailySpendState = {
  maxEthPerDay: bigint;
  dayStart: bigint;
  daySpent: bigint;
  now: bigint;
};

export function remainingWei(state: DailySpendState): bigint {
  const { maxEthPerDay, dayStart, daySpent, now } = state;
  const rolledOver = dayStart === 0n || now >= dayStart + DAY_SECONDS;
  const spent = rolledOver ? 0n : daySpent;
  if (spent >= maxEthPerDay) {
    return 0n;
  }
  return maxEthPerDay - spent;
}

import { describe, expect, it } from "bun:test";
import { decodeFunctionData, encodeErrorResult, parseEther } from "viem";
import { accountAbi } from "../smart-account/abi.ts";
import { remainingWei } from "../smart-account/policy.ts";
import { DAY_SECONDS } from "../smart-account/types.ts";
import {
  CALL_GAS_LIMIT,
  EXECUTE_USER_OP_SELECTOR,
  VERIFICATION_GAS_LIMIT,
  encodeExecuteUserOpCallData,
  encodePayUsdUserOpCallData,
  mapRevertToReason,
  packAccountGasLimits,
  unpackUserOp,
  usdToAmount8dec,
  type PackedUserOp,
} from "../smart-account/userop.ts";

describe("remainingWei", () => {
  const maxEthPerDay = parseEther("0.05");

  it("returns the full daily cap when dayStart is unset", () => {
    expect(
      remainingWei({
        maxEthPerDay,
        dayStart: 0n,
        daySpent: parseEther("0.01"),
        now: 1_700_000_000n,
      }),
    ).toBe(maxEthPerDay);
  });

  it("subtracts daySpent within the current day", () => {
    const dayStart = 1_700_000_000n;
    expect(
      remainingWei({
        maxEthPerDay,
        dayStart,
        daySpent: parseEther("0.02"),
        now: dayStart + 60n,
      }),
    ).toBe(parseEther("0.03"));
  });

  it("resets after 24 hours", () => {
    const dayStart = 1_700_000_000n;
    expect(
      remainingWei({
        maxEthPerDay,
        dayStart,
        daySpent: parseEther("0.04"),
        now: dayStart + DAY_SECONDS,
      }),
    ).toBe(maxEthPerDay);
  });
});

describe("UserOp encoding", () => {
  it("uses the executeUserOp selector from EntryPoint v0.9", () => {
    expect(EXECUTE_USER_OP_SELECTOR).toBe("0x8dd7712f");
  });

  it("prefixes execute(to, wei, empty) with executeUserOp", () => {
    const to = "0x280f674d6433083a967dfe9d45d53ba8ca12e9e3";
    const value = 10_000_000_000_000n;
    const callData = encodeExecuteUserOpCallData(to, value);
    expect(callData.startsWith(EXECUTE_USER_OP_SELECTOR)).toBe(true);
    const inner =
      `0x${callData.slice(EXECUTE_USER_OP_SELECTOR.length)}` as `0x${string}`;
    const decoded = decodeFunctionData({ abi: accountAbi, data: inner });
    expect(decoded.functionName).toBe("execute");
    expect(decoded.args[0].toLowerCase()).toBe(to);
    expect(decoded.args[1]).toBe(value);
    expect(decoded.args[2]).toBe("0x");
  });

  it("encodes execute(account, 0, payUsd(to, usdAmount)) under executeUserOp", () => {
    const account = "0x4856e19b943778b7d4fe9c99e9167dd4ca495264";
    const to = "0x280f674d6433083a967dfe9d45d53ba8ca12e9e3";
    const usdAmount = usdToAmount8dec(1);
    const callData = encodePayUsdUserOpCallData(account, to, usdAmount);
    expect(callData.startsWith(EXECUTE_USER_OP_SELECTOR)).toBe(true);
    const inner =
      `0x${callData.slice(EXECUTE_USER_OP_SELECTOR.length)}` as `0x${string}`;
    const decoded = decodeFunctionData({ abi: accountAbi, data: inner });
    expect(decoded.functionName).toBe("execute");
    expect(decoded.args[0].toLowerCase()).toBe(account);
    expect(decoded.args[1]).toBe(0n);
    const payUsd = decodeFunctionData({
      abi: accountAbi,
      data: decoded.args[2],
    });
    expect(payUsd.functionName).toBe("payUsd");
    expect(payUsd.args[0].toLowerCase()).toBe(to);
    expect(payUsd.args[1]).toBe(100_000_000n);
  });

  it("unpacks packed gas limits", () => {
    const op: PackedUserOp = {
      sender: "0x17B0EbC7364222647086039a3B7a325FaC9C442a",
      nonce: 1n,
      initCode: "0x",
      callData: "0x",
      accountGasLimits: packAccountGasLimits(),
      preVerificationGas: 150_000n,
      gasFees: packAccountGasLimits(2n * 10n ** 9n, 10n * 10n ** 9n),
      paymasterAndData: "0x",
      signature: "0x",
    };
    const unpacked = unpackUserOp(op);
    expect(BigInt(unpacked.verificationGasLimit)).toBe(VERIFICATION_GAS_LIMIT);
    expect(BigInt(unpacked.callGasLimit)).toBe(CALL_GAS_LIMIT);
    expect(unpacked.factory).toBeUndefined();
  });
});

describe("mapRevertToReason", () => {
  it("maps RecipientNotAllowed to NOT_ALLOWED", () => {
    const data = encodeErrorResult({
      abi: accountAbi,
      errorName: "RecipientNotAllowed",
      args: ["0x000000000000000000000000000000000000dEaD"],
    });
    expect(mapRevertToReason(data)).toBe("NOT_ALLOWED");
  });

  it("maps OverDailyLimit to OVER_LIMIT", () => {
    const data = encodeErrorResult({
      abi: accountAbi,
      errorName: "OverDailyLimit",
      args: [parseEther("1"), 0n],
    });
    expect(mapRevertToReason(data)).toBe("OVER_LIMIT");
  });

  it("falls back to TX_FAILED", () => {
    expect(mapRevertToReason("0x")).toBe("TX_FAILED");
    expect(mapRevertToReason(undefined)).toBe("TX_FAILED");
  });
});

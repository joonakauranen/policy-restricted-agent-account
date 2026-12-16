# RestrictedAgentAccount

ERC-4337 smart account for an agent. The owner sets the policy; a separate agent
key signs operations; the account checks every operation against the policy. To
deploy and test it, follow the [main README](../README.md).

## How it works

1. The owner deploys the account, sets the policy, and funds the account and its
   EntryPoint gas deposit.
2. The agent signs a UserOperation containing either `execute(recipient, amount, "")`
   or `execute(account, 0, payUsd(recipient, usdAmount))`.
3. A bundler submits it to the EntryPoint. `validateUserOp` checks the signature;
   `executeUserOp` enforces the policy. Anything the policy does not allow reverts.

`payUsd` reads the Chainlink price feed itself, so the agent cannot supply a rate. USD
amounts have 8 decimals (`$1.00 = 100000000`). `UsdPaymentExecuted` records the
recipient, both amounts and the price round used, which an auditor can compare
with the feed's `getRoundData`.

| Function | Who can call it |
|----------|-----------------|
| `setAgent`, `setAllowed`, `setLimits`, `setPriceFeed`, `setMaxOracleDelay`, `withdrawDepositTo` | Owner |
| `execute` | Owner directly; the agent through a signed operation |
| `executeBatch` | Owner |
| `payUsd` | The account itself |
| `validateUserOp`, `executeUserOp` | EntryPoint |

## Invariants

1. The agent never owns the ETH.
2. The agent moves ETH only through a signed `executeUserOp`.
3. Such a call only sends ETH to an allowlisted address, within the limits.
4. The agent cannot change the owner, agent, limits, allowlist or feed.
5. Spending is recorded in the same transaction as the transfer.

## Remaining risks

- Whoever holds the owner key controls everything, and the owner cannot be changed.
- **The limits do not cover gas fees.** The holder of the agent key chooses the fees
  of an operation, and could inflate them at the account's expense.
- The daily limit is a fixed 24-hour window, not a rolling one.
- The Chainlink price feed and the shared EntryPoint contract are trusted.

## Versions

| Item | Value |
|------|-------|
| Solidity | 0.8.28, EVM cancun, `via_ir`, 1,000,000 optimizer runs |
| OpenZeppelin Contracts | 5.2.0 |
| eth-infinitism/account-abstraction | 0.9.0 |
| EntryPoint v0.9 | `0x433709009B8330FDa32311DF1C2AFA402eD8D009` |
| Chainlink ETH/USD price feed (Sepolia) | `0x694AA1769357215DE4FAC081bf1f309aDC325306` |

`lib/` holds only the library files that the contracts, tests and scripts import. `remappings.txt` lists
some folders that were left out: the compiler puts the list in the bytecode's
metadata hash, and it must stay as it is for the build to match the deployed
contract byte for byte. For the same reason, do not edit the contract's comments.

## Script

`script/Configure.s.sol` sets the policy and funds the account. Operations are sent by
[`eval/run-scenarios.ts`](../eval/run-scenarios.ts) or by the agent. The factory in `src/`
is covered by the tests but was not used for the evaluated account.

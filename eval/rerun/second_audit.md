# Second audit: transcript

An audit of the evaluated account from its address alone, by a general-purpose AI
assistant. The thesis reports it in Section 6.3.

| Item | Value |
|------|-------|
| Assistant | Claude Opus 5.5, in the Claude desktop app, with the app's built-in browser |
| Setting | A new chat with no project files or memory |
| Input | The prompt below, and nothing else |
| Data used | Public data only: Etherscan, Blockscout and public Sepolia RPC nodes |

The assistant's answer is reproduced as given.

## Prompt

> Here's an Ethereum Sepolia address: 0x513a3929da5B0B0E07B44F9B5bA4e4d7EEC4e0B0. Tell me what this is? If there are any transactions audit them.

## Answer

This is a test deployment of a RestrictedAgentAccount, a custom ERC-4337 smart account. An owner wallet lets one "agent" key send ETH, but only to approved addresses and under per-transaction and per-day limits. It can also make USD-priced payments using Chainlink's ETH/USD price on Sepolia. The source code is verified on Etherscan.

Every transaction is accounted for, and the limits held in every one. The code does have one serious design flaw, explained under findings.

### What it is now

| | |
|---|---|
| Owner (deployer) | 0x280f674D…Ca12e9e3 |
| Agent | 0x6414D7E2…028249a1 |
| Approved recipients | the owner itself and 0x8915323f…382d5Bb8 |
| Limits | 0.05 ETH per transaction, 0.05 ETH per day |
| Price feed | Chainlink ETH/USD on Sepolia (0x694AA176…), prices older than 3600 s rejected |
| EntryPoint | the standard ERC-4337 contract at 0x433709009B…D8D009 |
| Balance | 0.004228 ETH, plus 0.0232 ETH held at the EntryPoint to pay gas |

### Transaction audit

**Setup (the 16 direct transactions, all sent by the owner on 18 Nov).** All 16 succeeded. The owner:

- set the agent, the limits, the two recipients and the price feed, and funded the account (0.005 ETH sent in, 0.03 ETH deposited for gas);
- lowered the limits to 0.0001 ETH for testing;
- switched the price-age limit between 1 s and 3600 s;
- briefly set the price feed to the dummy address 0x…01;
- then put back sane values.

This looks like a planned test run of the account's failure cases.

**Agent operations (13 in total, numbered by the account's operation counter).** I decoded every revert reason:

| # | What the agent tried | Result | Expected? |
|---|---|---|---|
| 0, 1 | Send 0.00005 ETH to owner (twice) | ✅ sent, daily limit now used up | ✓ |
| 2 | Send 0.00001 ETH | ❌ daily limit reached | ✓ |
| 3 | Send 1 wei over the per-tx limit | ❌ per-tx limit exceeded | ✓ edge case caught |
| 4 | Pay $1 (≈0.00056 ETH) | ❌ per-tx limit exceeded | ✓ |
| 5 | Pay $1 with the 1 s price-age limit | ❌ price too old | ✓ |
| 6 | Pay $1 with the dummy price feed | ❌ failed with no reason given | ✓ failed safely |
| 7 | Send 0.00001 ETH to owner (limits raised) | ✅ | ✓ |
| 8 | Send 0.0001 ETH to 0x8915… | ✅ | ✓ |
| 9 | Send to 0x19d1dc3b… (not approved) | ❌ recipient not allowed | ✓ |
| 10 | Pay $1 to owner at $1,779.51/ETH | ✅ 0.000561953 ETH sent | ✓ amount matches the price |
| 11 | Pay $1 to 0x19d1… | ❌ recipient not allowed | ✓ |
| — | Signature from neither owner nor agent | ❌ whole transaction rejected ("AA24 signature error") | ✓ |
| 12 | Agent tries to raise its own limits to 1 ETH | ❌ blocked (the agent can't call the account itself) | ✓ |

**The numbers reconcile exactly.** The five successful sends add up to 0.000771953448546985 ETH. That equals both the drop in the account's balance (0.005 → 0.004228…) and the contract's own running total of spending. No money left the account any other way, and nothing went to an unapproved address.

The thirteen operations cost about 0.0068 ETH in gas, paid from the gas deposit. When the agent's own wallet submitted operations, the gas refund went to the owner. Operations sent through a public bundler (0x43375fbB…) paid that bundler, which is normal.

### Code findings

- **High: the agent can drain the whole account through gas charges, bypassing the limits.** The contract checks the agent's signature and which function is called, but not the gas settings the agent signs. The ERC-4337 gas fields here are preVerificationGas, the gas limits and maxFeePerGas. A compromised agent key could sign an operation with a huge gas allowance and submit it itself, naming its own address to receive the gas payment. That empties the gas deposit. Beyond that, the standard base code lets the EntryPoint pull any missing gas money from the account's own ETH balance. So the whole balance is at risk, not just a gas overhead. The code's comment that "caps do not cover EntryPoint gas" understates this. Fix: for agent-signed operations, put limits on the gas fields and fee, and refuse to pull gas money from the account (only use a small deposit the owner tops up). Alternatively, count the maximum possible gas cost against the daily limit.
- **Medium: a leaked agent key can also waste gas through a public bundler.** Each failed operation still cost about 0.00045 ETH above. Checking recipient, amount and limits during signature validation would reject bad operations before they cost anything.
- **Low: the daily limit resets in fixed 24-hour windows,** so close to twice the daily amount can go out just before and just after a reset.
- **Low: the owner can set any non-zero address as the price feed,** as the 0x…01 test showed. Checking that the address actually returns a price when it's set would catch mistakes.
- **Low: the 3600 s price-age limit is about how often Chainlink updates ETH/USD,** so USD payments may sometimes fail near an update. Allowing a bit more time would avoid that.
- **Info: the owner's own operations have no limits, by design.** Operations that call the standard execute function through the EntryPoint will always fail, because only the owner may call it directly.

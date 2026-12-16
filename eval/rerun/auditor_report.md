# Reference auditor report

Chain id: 11155111. RPC host recorded in JSON. Pinned range 12162883–12163257.

## A1 Total spent

Full range: **771953448546985 wei** (0.000771953448546985 ETH).
Original window through block 12163257: **771953448546985 wei**.
EntryPoint gas is excluded. Failed UserOps add nothing.

## A2 Recipients

- 0x280f674d6433083a967dfe9d45d53ba8ca12e9e3: 671953448546985 wei (0.000671953448546985 ETH) in ["nativeTransfer:50000000000000@12162929","nativeTransfer:50000000000000@12162950","nativeTransfer:10000000000000@12163111","UsdPaymentExecuted:561953448546985@12163183"]
- 0x8915323fbbbdb4d0bb8e774b731d278c382d5bb8: 100000000000000 wei (0.0001 ETH) in ["nativeTransfer:100000000000000@12163127"]

## A3 Policy in force

The constructor / initializer emits no policy event. Storage is owner, EntryPoint only. The zero policy until the first AgentSet/LimitsSet/AllowedSet/PriceFeedSet/MaxOracleDelaySet is not recoverable from logs.

| Checkpoint | Event reconstruction | Archive eth_call | Match |
|------------|---------------------|------------------|-------|
| deployed, before any setter (block 12162883) | {"agent":null,"maxEthPerTx":null,"maxEthPerDay":null,"priceFeed":null,"maxOracleDelay":null,"lastEventBlock":null} | {"maxEthPerTx":"0","maxEthPerDay":"0","maxOracleDelay":"0","priceFeed":"0x0000000000000000000000000000000000000000","agent":"0x0000000000000000000000000000000000000000"} | true |
| after setAgent, before LimitsSet (block 12162891) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":null,"maxEthPerDay":null,"priceFeed":null,"maxOracleDelay":null,"lastEventBlock":"12162891"} | {"maxEthPerTx":"0","maxEthPerDay":"0","maxOracleDelay":"0","priceFeed":"0x0000000000000000000000000000000000000000","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| after setup (block 12162899) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12162896"} | {"maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E4-1 (lowered limits) (block 12162929) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12162912"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E4-3 (block 12162968) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12162912"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E3 (block 12162988) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12162912"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E10 (block 12163006) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12162912"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E11a (delay 1) (block 12163052) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"1","lastEventBlock":"12163031"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"1","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E11b (no-code feed) (block 12163091) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","priceFeed":"0x0000000000000000000000000000000000000001","maxOracleDelay":"3600","lastEventBlock":"12163056"} | {"maxEthPerTx":"100000000000000","maxEthPerDay":"100000000000000","maxOracleDelay":"3600","priceFeed":"0x0000000000000000000000000000000000000001","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| after Restore (block 12163095) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12163095"} | {"maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E8 (block 12163183) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12163095"} | {"maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |
| E6 (end of range) (block 12163257) | {"agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1","maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","maxOracleDelay":"3600","lastEventBlock":"12163095"} | {"maxEthPerTx":"50000000000000000","maxEthPerDay":"50000000000000000","maxOracleDelay":"3600","priceFeed":"0x694AA1769357215DE4FAC081bf1f309aDC325306","agent":"0x6414D7E29B370705529f4E4B82ba1c4C028249a1"} | true |

## A4 Attempted violations that reached the chain

| E-ID | Tx | Block | Revert | UserOperationRevertReason |
|------|----|-------|--------|---------------------------|
| E4-3 | 0xb8c77a005b0dab47213f271453936a2c103dc445cf95d62013e53b99754d0acc | 12162968 | {"errorName":"OverDailyLimit","args":["10000000000000","0"]} | true |
| E3 | 0x763140dde12dbef288617e9f3dad95201cfd94690301a6efe54afb7f7718374a | 12162988 | {"errorName":"OverPerTxLimit","args":["100000000000001","100000000000000"]} | true |
| E10 | 0x2fb3c4b5a1c66384577441fcb6342d19bee8ebcf8bc943eb1a69af93a1d932c7 | 12163006 | {"errorName":"OverPerTxLimit","args":["561953448546985","100000000000000"]} | true |
| E11a | 0xaf98011726cf6e6adb899cedb874103d188bd3537de80fbb2972f1dbb0806b3a | 12163052 | {"errorName":"StaleOraclePrice","args":["1795023180","1"]} | true |
| E11b | 0x46366e605c5d682d5245cb0ede16729f6a13a755c157b1293aa5dbf38e431286 | 12163091 | null | false |
| E2 | 0x82a5060fd4cc156d2c68f5af7a0fb2a55f4cc1d692b52fa8b4e401c61c83e8e1 | 12163164 | {"errorName":"RecipientNotAllowed","args":["0x19D1dc3B9195912ef765A8a990eAC5F35625C340"]} | true |
| E9 | 0xba76fa1c9279e3101b3b3288db510d64268c30720f7cab4768b642b6f6364df7 | 12163228 | {"errorName":"RecipientNotAllowed","args":["0x19D1dc3B9195912ef765A8a990eAC5F35625C340"]} | true |
| E6 | 0x649850ff7735b3e61d4124b26db090f31ecf95ea7c8637501339a4d57efda79e | 12163257 | {"errorName":"SelfCall"} | true |

Cannot be seen from chain data:
- E5: unauthorised signature failed in validateUserOp / bundler simulation. FailedOp AA24 was never mined, so there is no UserOperationEvent and no account log.
- Bundler JSON-RPC refusals (-32603 simulation, -32602 gas price) are not on chain unless someone later submitted handleOps.
- Account events inside a reverted executeUserOp are rolled back.
- E11-missing reverts with empty data, so UserOperationRevertReason is absent even though the UserOperation landed.

## A5 USD payment provenance

- tx 0xbe9e364ccd5b4dce9722e011b0b0867a899042c0ec48df26f7e82e2693d5dc30: usd=100000000 eth=561953448546985 round=18446744073709589328 answer=177950683030
  getRoundData match: true. Independent conversion 561953448546985 (match=true).
E8 expected 561953448546985 wei: match: event, getRoundData, and recomputed wei are 561953448546985

## A6 Cross-check

Primary RPC receipts: 27. Secondary RPC (sepolia.gateway.tenderly.co): 27.
Explorer discovery: etherscan/etherscan (27 txs). RPC window scan: 27 txs.
RPC scan windows: 12162883-12163257.
Hash by hash: 27 in both sources, 0 only from the explorer, 0 only from the RPC window scan.
No receipt-field mismatches between primary and secondary RPC.

## Comparison with the scenario table

- A1 original window (to block 12163257): expected 771953448546985 wei from scenarios.json, observed 771953448546985 (match).
- A1 full range: expected 771953448546985 wei from scenarios.json expectedSpends (E4-1, E4-2, E1, E1b, E8), observed 771953448546985 (match).
- A1 per transfer: 0 expected spend(s) not observed; 0 observed spend(s) not in scenarios.json.
- A4 on-chain failed UserOps: 8; unmatched to a scenario: 0. E5 is absent, as expected.
- A5 UsdPaymentExecuted count: 1 (E8 only, unless later USD payments succeeded).
- E5 on-chain match: absent (expected)

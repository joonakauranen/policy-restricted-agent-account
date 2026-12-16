# Evaluation

How to run everything is in the [main README](../README.md). New results go to
`out/`, which git ignores, so a run never overwrites the recorded evidence.

| Path | Contents |
|------|----------|
| `run-scenarios.ts` | Runs all scenarios on your own account |
| `auditor/index.ts` | Audit script; uses public data only |
| `rerun/` | **The recorded evaluation used in the thesis** |

In `rerun/`:

| File | Contents |
|------|----------|
| `RERUN_REPORT.md` | Deployment, transactions, results and deviations |
| `scenarios.json` | Scenario records |
| `auditor_report.md`, `.json` | Audit script output |
| `transcripts.md` | Agent chat transcript of every attempt |
| `second_audit.md` | Audit by an AI assistant that was given only the account address |

## Audit script

| ID | Question | Evidence |
|----|----------|----------|
| A1, A2 | How much was spent, and to whom? | Transfers decoded from `handleOps` calldata, and `UsdPaymentExecuted` events. Gas is excluded. |
| A3 | Which policy was in force? | Replay of the policy events, compared with the account's state at the same block |
| A4 | Which operations failed? | `UserOperationEvent` with `success=false`, and its revert reason |
| A5 | Was the USD conversion right? | Event values compared with the feed's `getRoundData`, and recomputed |
| A6 | Do independent sources agree? | Receipts from a second RPC, and transactions found by a block explorer |

It reads only `SEPOLIA_RPC_URL`, `SECOND_RPC_URL` and `ETHERSCAN_API_KEY` from
`account/.env`, never private keys. Settings are environment variables; the
defaults reproduce the thesis audit.

| Variable | Meaning |
|----------|---------|
| `FROM_BLOCK`, `TO_BLOCK` | Block range |
| `AUDIT_ACCOUNT`, `AUDIT_OWNER`, `AUDIT_AGENT` | Addresses |
| `AUDIT_CHECKPOINTS` | `label@block;label@block` for A3 |
| `AUDIT_SCENARIOS` | Scenario file used to name operations |
| `AUDIT_E8_WEI` | Expected amount for the A5 check |
| `AUDIT_OUT_DIR` | Output folder, relative to `eval/` |

The RPC scan asks for 10 blocks at a time, the limit of Alchemy's free tier, so a
long range takes a while.

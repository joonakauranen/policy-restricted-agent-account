# Agent

ElizaOS agent that pays only through `RestrictedAgentAccount`. It makes no policy
checks of its own; the account enforces the policy. Setup and use are in the
[main README](../README.md#step-6a-run-the-scenarios-with-the-agent).

```bash
bun install --frozen-lockfile
bun test              # mock account, no network
bun run type-check
bun run start         # chat at http://localhost:3000; can spend testnet ETH
```

| Path | Purpose |
|------|---------|
| `src/smart-account/action.ts` | `TRANSFER_ETH` and `PAY_USD` actions |
| `src/smart-account/provider.ts` | Gives the model the limits, balance and allowlist |
| `src/smart-account/onchain-service.ts`, `userop.ts` | Build, sign and submit operations |
| `src/smart-account/service.ts`, `policy.ts` | Mock account used by the tests |
| `src/character.ts` | System prompt and plugins |
| `src/ollama-chat-fetch.ts` | Makes small local models return usable answers |

The address and amount are read from the request text, not from the model's
output. `SMART_ACCOUNT_MODE` in `.env` selects `onchain` or `mock`.

# Instructions for coding agents

`README.md` is the guide. Follow its steps in order. It has two tasks:

- **Audit** (section 1): read-only. Needs `SEPOLIA_RPC_URL` and `ETHERSCAN_API_KEY`.
- **Full run** (section 2): sends transactions on Sepolia. Use step 6b unless the user
  asks for the agent's chat (6a).

## Ask the user for

- The RPC URL and the Etherscan key. Ask them to put these in `account/.env` themselves.
- About 0.1 Sepolia ETH, sent to the owner address you create.
- A clear yes before the first transaction. Say what will be sent and from which address.

## Creating the keys

Write new keys straight to `account/.env` without printing them. From the repository
root, after copying `.env.example`:

```bash
for who in ETH AGENT; do
  key=0x$(openssl rand -hex 32)
  sed -i.bak "s|^${who}_PRIVATE_KEY=.*|${who}_PRIVATE_KEY=$key|" account/.env
  [ $who = ETH ] && sed -i.bak "s|^ETH_PUBLIC_KEY=.*|ETH_PUBLIC_KEY=$(cast wallet address "$key")|" account/.env
done; rm -f account/.env.bak; unset key
```

Do this only if the key fields are empty. Use the owner as `RECIPIENT`. For
`RECIPIENT_2`, ask for an address, or create one and send it 0.0001 ETH from the owner.

## Rules

- Sepolia only (chain id 11155111), never mainnet.
- Never print, log or commit keys. The owner key never goes in `ai-governance/.env`.
- Do not change `eval/rerun/`: it is the recorded evidence. New output goes to `eval/out/`.
- Do not change `account/src/`, `account/foundry.toml` or `account/remappings.txt`,
  comments included. The build must match the deployed bytecode.
- Do not add policy checks to the agent. The account enforces the policy.
- Use `bun`, not npm or yarn.
- Report failed scenarios as they are. Do not change code or policy to make them pass.

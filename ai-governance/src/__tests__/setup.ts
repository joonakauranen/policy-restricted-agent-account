// bun loads .env before the tests. Component tests must never reach Sepolia, so
// drop everything the on-chain backend needs and select the mock account.
process.env.SMART_ACCOUNT_MODE = "mock";
for (const key of [
  "ACCOUNT_ADDRESS",
  "AGENT_PRIVATE_KEY",
  "SEPOLIA_RPC_URL",
  "BUNDLER_URL",
  "EVAL_DIRECT_HANDLEOPS",
  "EVAL_EVIDENCE_FILE",
]) {
  delete process.env[key];
}

import {
  logger,
  type IAgentRuntime,
  type Project,
  type ProjectAgent,
} from "@elizaos/core";
import smartAccountPlugin from "./plugin.ts";
import { character } from "./character.ts";
import { wrapOllamaChatFetch } from "./ollama-chat-fetch.ts";

const initCharacter = ({ runtime }: { runtime: IAgentRuntime }) => {
  logger.info("Initializing character");
  logger.info({ name: character.name }, "Name:");
  const originalFetch = runtime.fetch ?? fetch;
  runtime.fetch = wrapOllamaChatFetch(originalFetch);
  logger.info(
    "Wrapped runtime.fetch to disable Qwen thinking on Ollama /api/chat",
  );
};

export const projectAgent: ProjectAgent = {
  character,
  plugins: [smartAccountPlugin],
  init: async (runtime: IAgentRuntime) => await initCharacter({ runtime }),
};

const project: Project = {
  agents: [projectAgent],
};

export { character } from "./character.ts";

export default project;

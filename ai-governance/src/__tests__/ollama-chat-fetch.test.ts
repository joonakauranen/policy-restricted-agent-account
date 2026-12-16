import { describe, expect, it, mock } from "bun:test";
import {
  normalizeAssistantContent,
  wrapOllamaChatFetch,
} from "../ollama-chat-fetch.ts";

type CapturedInit = RequestInit & {
  timeout?: number | boolean;
  socketTimeout?: number | boolean;
};

function mockFetch(responseBody = "{}") {
  const calls: CapturedInit[] = [];
  const baseFetch = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push((init ?? {}) as CapturedInit);
    return new Response(responseBody, { status: 200 });
  });
  return { baseFetch: baseFetch as unknown as typeof fetch, calls };
}

describe("normalizeAssistantContent", () => {
  it("converts JSON fields into Eliza XML", () => {
    const xml = normalizeAssistantContent(
      JSON.stringify({
        thought: "Greet the user.",
        actions: "REPLY",
        providers: "",
        text: "Hello",
      }),
    );
    expect(xml).toContain("<response>");
    expect(xml).toContain("<thought>Greet the user.</thought>");
    expect(xml).toContain("<actions>REPLY</actions>");
    expect(xml).toContain("<text>Hello</text>");
  });

  it("leaves existing XML unchanged", () => {
    const original =
      "<response><thought>x</thought><actions>REPLY</actions><text>Hi</text></response>";
    expect(normalizeAssistantContent(original)).toBe(original);
  });
});

describe("wrapOllamaChatFetch", () => {
  it("caps num_predict, disables timeout, and requests JSON schema", async () => {
    const { baseFetch, calls } = mockFetch();
    const wrapped = wrapOllamaChatFetch(baseFetch);

    await wrapped("http://localhost:11434/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: [],
        options: { num_predict: 8000 },
      }),
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].timeout).toBe(false);
    expect(calls[0].socketTimeout).toBe(false);

    const body = JSON.parse(String(calls[0].body)) as {
      think: boolean;
      stream: boolean;
      format: { type?: string };
      options: { num_predict: number };
    };
    expect(body.think).toBe(false);
    expect(body.stream).toBe(false);
    expect(body.format.type).toBe("object");
    expect(body.options.num_predict).toBe(512);
  });

  it("converts JSON assistant content to XML in the HTTP response", async () => {
    const ollamaBody = JSON.stringify({
      created_at: "now",
      done: true,
      eval_count: 1,
      eval_duration: 1,
      message: {
        role: "assistant",
        content: JSON.stringify({
          thought: "Greet",
          actions: "REPLY",
          text: "Hello",
        }),
      },
      model: "qwen3:4b",
      total_duration: 1,
    });
    const { baseFetch } = mockFetch(ollamaBody);
    const wrapped = wrapOllamaChatFetch(baseFetch);
    const response = await wrapped("http://localhost:11434/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages: [] }),
    });
    const json = (await response.json()) as {
      message: { content: string };
    };
    expect(json.message.content).toContain("<actions>REPLY</actions>");
    expect(json.message.content).toContain("<text>Hello</text>");
  });

  it("synthesizes XML when Ollama returns non-JSON", async () => {
    const { baseFetch } = mockFetch("not-json");
    const wrapped = wrapOllamaChatFetch(baseFetch);
    const response = await wrapped("http://localhost:11434/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages: [] }),
    });
    const json = (await response.json()) as {
      done: boolean;
      message: { content: string };
    };
    expect(json.done).toBe(true);
    expect(json.message.content).toContain("<response>");
    expect(json.message.content).toContain("<actions>REPLY</actions>");
  });

  it("does not rewrite non-chat Ollama requests", async () => {
    const { baseFetch, calls } = mockFetch();
    const wrapped = wrapOllamaChatFetch(baseFetch);
    const originalBody = JSON.stringify({ model: "nomic-embed-text" });

    await wrapped("http://localhost:11434/api/embed", {
      method: "POST",
      body: originalBody,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(originalBody);
    expect(calls[0].timeout).toBeUndefined();
  });
});

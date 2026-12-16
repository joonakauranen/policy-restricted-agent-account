import { logger } from "@elizaos/core";

const TEXT_NUM_PREDICT = 512;
const OBJECT_NUM_PREDICT = 256;

/** Bun `fetch` extras. Default idle/TTFB timeout is ~5 minutes. */
type BunFetchInit = RequestInit & {
  timeout?: number | boolean;
  socketTimeout?: number | boolean;
};

const ELIZA_CHAT_SCHEMA = {
  type: "object",
  properties: {
    thought: { type: "string" },
    actions: { type: "string" },
    providers: { type: "string" },
    text: { type: "string" },
  },
  required: ["thought", "actions", "text"],
} as const;

type OllamaChatPayload = {
  think?: boolean;
  stream?: boolean;
  format?: unknown;
  options?: Record<string, unknown>;
  message?: { content?: string; role?: string };
};

function isOllamaChatRequest(url: string, method?: string): boolean {
  const normalizedMethod = (method ?? "GET").toUpperCase();
  if (normalizedMethod !== "POST") {
    return false;
  }
  try {
    const path = new URL(url, "http://localhost").pathname;
    return path.endsWith("/chat");
  } catch {
    return url.includes("/chat") && !url.includes("/embed");
  }
}

async function readBody(body: RequestInit["body"]): Promise<string | null> {
  if (body == null) {
    return null;
  }
  if (typeof body === "string") {
    return body;
  }
  if (body instanceof URLSearchParams) {
    return body.toString();
  }
  if (
    typeof body === "object" &&
    "text" in body &&
    typeof body.text === "function"
  ) {
    return body.text();
  }
  return null;
}

function capChatBody(raw: string): string {
  const payload = JSON.parse(raw) as OllamaChatPayload;

  payload.think = false;
  payload.stream = false;

  const isObjectCall = payload.format === "json";
  if (!isObjectCall) {
    payload.format = ELIZA_CHAT_SCHEMA;
  }

  const cap = isObjectCall ? OBJECT_NUM_PREDICT : TEXT_NUM_PREDICT;
  const options = payload.options ?? {};
  const current =
    typeof options.num_predict === "number" ? options.num_predict : cap;
  options.num_predict = Math.min(current, cap);
  payload.options = options;

  const formatLabel =
    payload.format === "json"
      ? "json"
      : payload.format && typeof payload.format === "object"
        ? "eliza-xml-schema"
        : String(payload.format ?? "text");

  logger.info(
    `[Ollama chat wrap] think=false format=${formatLabel} num_predict=${options.num_predict} timeout=false`,
  );

  return JSON.stringify(payload);
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function fieldToString(value: unknown): string {
  if (value == null) {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map(String).join(",");
  }
  return String(value);
}

function toElizaXml(fields: Record<string, unknown>): string {
  const thought = fieldToString(fields.thought) || "Reply to the user.";
  const actions = fieldToString(fields.actions) || "REPLY";
  const providers = fieldToString(fields.providers);
  const text = fieldToString(fields.text);
  return `<response>
  <thought>${escapeXml(thought)}</thought>
  <actions>${escapeXml(actions)}</actions>
  <providers>${escapeXml(providers)}</providers>
  <text>${escapeXml(text)}</text>
</response>`;
}

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function normalizeAssistantContent(content: string): string {
  if (content.includes("<response>")) {
    return content;
  }
  const parsed = tryParseJsonObject(content);
  if (
    parsed &&
    (parsed.thought != null || parsed.actions != null || parsed.text != null)
  ) {
    return toElizaXml(parsed);
  }
  return content;
}

function syntheticOllamaChatResponse(content: string): string {
  return JSON.stringify({
    created_at: new Date().toISOString(),
    done: true,
    done_reason: "stop",
    eval_count: 0,
    eval_duration: 0,
    message: { role: "assistant", content },
    model: "unknown",
    total_duration: 0,
  });
}

async function normalizeOllamaChatResponse(
  response: Response,
): Promise<Response> {
  const raw = await response.text();
  let payload: OllamaChatPayload;
  try {
    payload = JSON.parse(raw) as OllamaChatPayload;
  } catch {
    logger.warn(
      "[Ollama chat wrap] Non-JSON chat response; synthesizing XML REPLY",
    );
    return new Response(
      syntheticOllamaChatResponse(
        toElizaXml({
          thought: "Ollama returned an invalid payload.",
          actions: "REPLY",
          providers: "",
          text: "The local model returned an invalid response. Please try again.",
        }),
      ),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  const content = payload.message?.content;
  if (typeof content === "string" && content.length > 0) {
    const normalized = normalizeAssistantContent(content);
    if (normalized !== content) {
      payload.message = { ...payload.message, content: normalized };
    }
  }

  return new Response(JSON.stringify(payload), {
    status: response.status,
    statusText: response.statusText,
    headers: { "Content-Type": "application/json" },
  });
}

export function wrapOllamaChatFetch(baseFetch: typeof fetch): typeof fetch {
  const wrapped: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method =
      init?.method ??
      (typeof input === "object" && !(input instanceof URL)
        ? input.method
        : "GET");

    if (!isOllamaChatRequest(url, method)) {
      return baseFetch(input as RequestInfo, init);
    }

    const originalBody =
      init?.body ??
      (typeof input === "object" && !(input instanceof URL)
        ? input.body
        : undefined);

    try {
      const raw = await readBody(originalBody);
      if (raw == null) {
        return baseFetch(input as RequestInfo, init);
      }

      const nextBody = capChatBody(raw);
      // plugin-ollama uses stream:false, so Ollama sends nothing until the
      // full reply is done. qwen3:4b on CPU often exceeds Bun's ~5 minute
      // default, which surfaces as "The operation timed out."
      const nextInit: BunFetchInit = {
        ...init,
        method: method ?? "POST",
        body: nextBody,
        headers: init?.headers,
        timeout: false,
        socketTimeout: false,
      };
      const response = await baseFetch(url, nextInit);
      return normalizeOllamaChatResponse(response);
    } catch (error) {
      logger.warn(
        { error },
        "[Ollama chat wrap] Failed to adjust chat body; sending original request",
      );
      return baseFetch(input as RequestInfo, init);
    }
  };

  return wrapped;
}

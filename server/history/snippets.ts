import type { SnippetRole } from "../../shared/history/contracts";

export interface Extracted {
  role: SnippetRole;
  text: string;
  timestamp?: string;
}

/** Lines longer than this are never parsed as JSON. */
export const PARSE_CAP = 1024 * 1024;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Joins the `text` parts of a content array, or returns a plain string content as is. */
function textParts(content: unknown, keys: readonly string[] = ["text"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (!isRecord(part) || (part.type && !["text", "input_text", "output_text"].includes(String(part.type)))) continue;
    for (const key of keys) {
      const value = asString(part[key]);
      if (value) {
        parts.push(value);
        break;
      }
    }
  }
  return parts.join("\n");
}

function classifyClaude(record: Record<string, unknown>): Extracted | null {
  const type = asString(record["type"]);
  const timestamp = asString(record["timestamp"]) ?? undefined;
  const message = isRecord(record["message"]) ? record["message"] : null;
  if (type === "user" && message) {
    const content = message["content"];
    if (typeof content === "string") {
      // Strings starting with a tag are injected notifications, not something the user typed.
      return { role: content.trimStart().startsWith("<") ? "other" : "user", text: content, timestamp };
    }
    if (Array.isArray(content)) {
      const typed: string[] = [];
      const results: string[] = [];
      for (const part of content) {
        if (!isRecord(part)) continue;
        if (part["type"] === "text") {
          const text = asString(part["text"]);
          if (text) typed.push(text);
        } else if (part["type"] === "tool_result") {
          const text = textParts(part["content"]);
          if (text) results.push(text);
        }
      }
      if (typed.length > 0) return { role: "user", text: typed.join("\n"), timestamp };
      if (results.length > 0) return { role: "tool", text: results.join("\n"), timestamp };
    }
    return { role: "other", text: "", timestamp };
  }
  if (type === "assistant" && message) {
    const content = message["content"];
    const spoken: string[] = [];
    const tools: string[] = [];
    if (Array.isArray(content)) {
      for (const part of content) {
        if (!isRecord(part)) continue;
        if (part["type"] === "text") {
          const text = asString(part["text"]);
          if (text) spoken.push(text);
        } else if (part["type"] === "tool_use") {
          const name = asString(part["name"]) ?? "tool";
          tools.push(`${name} ${safeStringify(part["input"])}`);
        }
      }
    } else if (typeof content === "string") {
      spoken.push(content);
    }
    if (spoken.length > 0) return { role: "assistant", text: spoken.join("\n"), timestamp };
    if (tools.length > 0) return { role: "tool", text: tools.join("\n"), timestamp };
    return { role: "other", text: "", timestamp };
  }
  if (type === "ai-title") return { role: "other", text: asString(record["aiTitle"]) ?? "", timestamp };
  if (type === "last-prompt") {
    return { role: "other", text: asString(record["lastPrompt"]) ?? "", timestamp };
  }
  return { role: "other", text: "", timestamp };
}

function classifyCodex(record: Record<string, unknown>): Extracted | null {
  const type = asString(record["type"]);
  const timestamp = asString(record["timestamp"]) ?? undefined;
  const payload = isRecord(record["payload"]) ? record["payload"] : null;
  if (!payload) return { role: "other", text: "", timestamp };
  const payloadType = asString(payload["type"]);
  if (type === "response_item") {
    if (payloadType === "message") {
      const role = asString(payload["role"]);
      const text = textParts(payload["content"]);
      if (role === "user") return { role: "user", text, timestamp };
      if (role === "assistant") return { role: "assistant", text, timestamp };
      return { role: "other", text, timestamp };
    }
    if (payloadType === "function_call" || payloadType === "custom_tool_call") {
      const name = asString(payload["name"]) ?? "tool";
      const args = payload["arguments"] ?? payload["input"];
      return { role: "tool", text: `${name} ${typeof args === "string" ? args : safeStringify(args)}`, timestamp };
    }
    if (payloadType === "function_call_output" || payloadType === "custom_tool_call_output") {
      return { role: "tool", text: textParts(payload["output"]), timestamp };
    }
    return { role: "other", text: "", timestamp };
  }
  if (type === "event_msg") {
    if (payloadType === "user_message") {
      return { role: "user", text: asString(payload["message"]) ?? "", timestamp };
    }
    if (payloadType === "agent_message") {
      return { role: "assistant", text: asString(payload["message"]) ?? "", timestamp };
    }
    if (payloadType === "item_completed" && isRecord(payload["item"])) {
      const item = payload["item"];
      const itemType = asString(item["type"]);
      const text = textParts(item["content"]);
      if (itemType === "UserMessage" || itemType === "userMessage") return { role: "user", text, timestamp };
      if (itemType === "AgentMessage" || itemType === "agentMessage") {
        return { role: "assistant", text, timestamp };
      }
    }
    return { role: "other", text: "", timestamp };
  }
  return { role: "other", text: "", timestamp };
}

/** Best-effort extraction for providers whose record shape is not known. */
function classifyGeneric(record: Record<string, unknown>): Extracted {
  const timestamp = asString(record["timestamp"]) ?? undefined;
  const message = isRecord(record["message"]) ? record["message"] : record;
  // OMP and Pi wrap the message one level down (`{"type":"message","message":{"role":"user",…}}`),
  // so the record's own `type` is a wrapper tag, never the speaker; the message's role wins and
  // the record's own is kept only for providers that put it there.
  const role = asString(record["role"]) ?? asString(message["role"]) ?? asString(record["type"]);
  const text = textParts(message["content"] ?? message["text"] ?? record["text"]);
  if (role === "user") return { role: "user", text, timestamp };
  if (role === "assistant") return { role: "assistant", text, timestamp };
  return { role: "other", text, timestamp };
}

function safeStringify(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}

export function classifyLine(raw: string, provider: string): Extracted | null {
  if (raw.length > PARSE_CAP) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  switch (provider) {
    case "claude":
      return classifyClaude(parsed);
    case "codex":
      return classifyCodex(parsed);
    default:
      return classifyGeneric(parsed);
  }
}

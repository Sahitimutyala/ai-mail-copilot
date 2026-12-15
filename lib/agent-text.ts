/** Helpers for reading chat messages from the CopilotKit agent. */

interface MessageLike {
  role: string;
  content?: unknown;
}

/** Plain text of a message's content (string, or text parts of a multi-part message). */
export function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text: unknown }).text ?? "")
          : ""
      )
      .join(" ");
  }
  return "";
}

/** The most recent thing the user asked: the "original prompt" of an AI draft. */
export function lastUserPrompt(messages: readonly MessageLike[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      const text = messageText(messages[i].content).trim();
      if (text) return text;
    }
  }
  return "";
}

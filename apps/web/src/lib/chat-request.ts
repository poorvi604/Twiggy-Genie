import { z } from "zod";

export const MAX_CHAT_MESSAGE_CHARS = 24000;
export const MAX_CHAT_MESSAGES_INPUT = 100;
export const MAX_CHAT_MESSAGES_STORED = 50;

const RawChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_CHAT_MESSAGE_CHARS),
});

export function normalizeChatMemory(rawMemory: unknown): Record<string, unknown> {
  if (rawMemory && typeof rawMemory === "object" && !Array.isArray(rawMemory)) {
    return rawMemory as Record<string, unknown>;
  }
  return {};
}

/**
 * Sanitizes client/localStorage chat history before sending to POST /api/chat:
 * - keeps only "user" | "assistant" roles with string content
 * - removes empty historical messages
 * - clamps historical messages to MAX_CHAT_MESSAGE_CHARS
 * - never truncates the latest user message
 */
export function sanitizeChatHistoryForApi(
  rawMessages: unknown,
  latestUserMessage?: { role: "user"; content: string },
  limit = 30
): Array<{ role: "user" | "assistant"; content: string }> {
  const historical: Array<{ role: "user" | "assistant"; content: string }> = [];

  if (Array.isArray(rawMessages)) {
    for (const item of rawMessages) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as { role?: unknown; content?: unknown };
      if (candidate.role !== "user" && candidate.role !== "assistant") continue;
      if (typeof candidate.content !== "string") continue;
      if (candidate.content.trim().length === 0) continue;

      historical.push({
        role: candidate.role,
        content: candidate.content.slice(0, MAX_CHAT_MESSAGE_CHARS),
      });
    }
  }

  if (latestUserMessage) {
    return [...historical, latestUserMessage].slice(-limit);
  }

  return historical.slice(-limit);
}

function preprocessChatBody(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }

  const record = raw as Record<string, unknown>;
  const normalizedMemory = normalizeChatMemory(record.memory);

  if (!Array.isArray(record.messages)) {
    return { ...record, memory: normalizedMemory };
  }

  const lastIdx = record.messages.length - 1;
  const clampedMessages = record.messages.map((msg, idx) => {
    // Never silently truncate the latest message; only clamp historical messages.
    if (idx === lastIdx || !msg || typeof msg !== "object" || Array.isArray(msg)) {
      return msg;
    }
    const m = msg as Record<string, unknown>;
    if (typeof m.content === "string" && m.content.length > MAX_CHAT_MESSAGE_CHARS) {
      return { ...m, content: m.content.slice(0, MAX_CHAT_MESSAGE_CHARS) };
    }
    return m;
  });

  return {
    ...record,
    messages: clampedMessages,
    memory: normalizedMemory,
  };
}

export const ChatBodySchema = z.preprocess(
  preprocessChatBody,
  z
    .object({
      messages: z.array(RawChatMessageSchema).min(1).max(MAX_CHAT_MESSAGES_INPUT),
      memory: z.record(z.unknown()).default({}),
    })
    .superRefine((data, ctx) => {
      const last = data.messages[data.messages.length - 1];
      if (!last || last.role !== "user" || last.content.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["messages"],
          message: "The latest message must be a non-empty user message.",
        });
      }
    })
    .transform((data) => {
      // Drop empty historical assistant/user entries (e.g. from interrupted streams)
      // while keeping the validated non-empty latest user message intact.
      const cleaned = data.messages.filter((m) => m.content.trim().length > 0);
      return {
        messages: cleaned.slice(-MAX_CHAT_MESSAGES_STORED),
        memory: data.memory,
      };
    })
);

export type ValidatedChatBody = z.infer<typeof ChatBodySchema>;

export function parseChatRequestBody(raw: unknown): ValidatedChatBody {
  return ChatBodySchema.parse(raw);
}

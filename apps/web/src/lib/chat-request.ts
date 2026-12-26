import { z } from "zod";

const RawChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(24000),
});

export const ChatBodySchema = z
  .object({
    messages: z.array(RawChatMessageSchema).min(1).max(100),
    memory: z.record(z.unknown()).optional().default({}),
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
      messages: cleaned.slice(-50),
      memory: data.memory,
    };
  });

export type ValidatedChatBody = z.infer<typeof ChatBodySchema>;

export function parseChatRequestBody(raw: unknown): ValidatedChatBody {
  return ChatBodySchema.parse(raw);
}

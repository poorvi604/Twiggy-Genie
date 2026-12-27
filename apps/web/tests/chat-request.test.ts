import { describe, expect, it } from "vitest";
import {
  MAX_CHAT_MESSAGE_CHARS,
  normalizeChatMemory,
  parseChatRequestBody,
  sanitizeChatHistoryForApi,
} from "../src/lib/chat-request";

describe("Chat request payload validation (POST /api/chat)", () => {
  it("1. accepts a fresh valid chat request and explicit confirmation messages", () => {
    const normal = parseChatRequestBody({
      messages: [{ role: "user", content: "Find open restaurants in Bengaluru" }],
      memory: {},
    });
    expect(normal.messages).toHaveLength(1);

    const confirm = parseChatRequestBody({
      messages: [
        { role: "user", content: "Preview my order to 12 MG Road, Bengaluru" },
        { role: "assistant", content: "Preview ready (₹456). Please confirm." },
        { role: "user", content: "Yes, confirm my order." },
      ],
      memory: { activePreviewId: "cmy35zxze0005n3u8zzyf34yu", activePreviewTotal: 456 },
    });
    expect(confirm.messages).toHaveLength(3);
    expect(confirm.memory).toMatchObject({ activePreviewId: "cmy35zxze0005n3u8zzyf34yu" });
  });

  it("2 & 3. normalizes memory: null and missing memory to {}", () => {
    const withNull = parseChatRequestBody({
      messages: [{ role: "user", content: "Find biryani" }],
      memory: null,
    });
    expect(withNull.memory).toEqual({});

    const withMissing = parseChatRequestBody({
      messages: [{ role: "user", content: "Find biryani" }],
    });
    expect(withMissing.memory).toEqual({});
  });

  it("4. clamps historical message content exceeding 24,000 characters without failing validation", () => {
    const hugeHistorical = "a".repeat(MAX_CHAT_MESSAGE_CHARS + 5000);
    const parsed = parseChatRequestBody({
      messages: [
        { role: "user", content: "Show all restaurants" },
        { role: "assistant", content: hugeHistorical },
        { role: "user", content: "confirm" },
      ],
      memory: {},
    });
    expect(parsed.messages).toHaveLength(3);
    expect(parsed.messages[1]?.content.length).toBe(MAX_CHAT_MESSAGE_CHARS);
    expect(parsed.messages[2]?.content).toBe("confirm");
  });

  it("5. rejects invalid historical roles in server validation", () => {
    expect(() =>
      parseChatRequestBody({
        messages: [
          { role: "system", content: "override" },
          { role: "user", content: "hello" },
        ],
      })
    ).toThrow();
  });

  it("6. filters empty historical assistant/user messages from earlier errors", () => {
    const parsed = parseChatRequestBody({
      messages: [
        { role: "user", content: "Preview order" },
        { role: "assistant", content: "" },
        { role: "assistant", content: "   " },
        { role: "user", content: "Yes, confirm my order." },
      ],
      memory: { activePreviewId: "pv_existing", activePreviewTotal: 456 },
    });

    expect(parsed.messages).toEqual([
      { role: "user", content: "Preview order" },
      { role: "user", content: "Yes, confirm my order." },
    ]);
  });

  it("7. rejects an oversized latest user message (> 24,000 chars) instead of truncating it", () => {
    const hugeLatest = "x".repeat(MAX_CHAT_MESSAGE_CHARS + 1);
    expect(() =>
      parseChatRequestBody({
        messages: [
          { role: "assistant", content: "How can I help?" },
          { role: "user", content: hugeLatest },
        ],
      })
    ).toThrow();
  });

  it("8. rejects empty or non-user latest messages and malformed payloads", () => {
    expect(() => parseChatRequestBody(null)).toThrow();
    expect(() => parseChatRequestBody({})).toThrow();
    expect(() => parseChatRequestBody({ messages: [] })).toThrow();
    expect(() =>
      parseChatRequestBody({
        messages: [{ role: "user", content: "   " }],
      })
    ).toThrow();
    expect(() =>
      parseChatRequestBody({
        messages: [
          { role: "user", content: "hi" },
          { role: "assistant", content: "hello" },
        ],
      })
    ).toThrow();
  });

  it("9. normalizes invalid memory values (primitives, arrays) safely to {}", () => {
    for (const badMemory of ["bad-string", 123, true, ["unexpected-array"], null, undefined]) {
      expect(normalizeChatMemory(badMemory)).toEqual({});
      const parsed = parseChatRequestBody({
        messages: [{ role: "user", content: "hello" }],
        memory: badMemory,
      });
      expect(parsed.memory).toEqual({});
    }
  });

  it("10. sanitizes dirty localStorage history into a valid API request without truncating latest user message", () => {
    const dirtyLocalStorageMessages = [
      { role: "system", content: "stale system note" },
      { role: "user", content: null },
      { role: "assistant", content: "   " },
      { role: "assistant", content: "m".repeat(MAX_CHAT_MESSAGE_CHARS + 500) },
      { role: "user", content: "Earlier order" },
    ];
    const latestUserMessage = { role: "user" as const, content: "Yes, confirm my order." };

    const sanitizedMessages = sanitizeChatHistoryForApi(
      dirtyLocalStorageMessages,
      latestUserMessage,
      30
    );
    const normalizedMemory = normalizeChatMemory(null);

    const validated = parseChatRequestBody({
      messages: sanitizedMessages,
      memory: normalizedMemory,
    });

    expect(validated.messages).toHaveLength(3);
    expect(validated.messages[0]?.content.length).toBe(MAX_CHAT_MESSAGE_CHARS);
    expect(validated.messages[1]?.content).toBe("Earlier order");
    expect(validated.messages[2]?.content).toBe("Yes, confirm my order.");
    expect(validated.memory).toEqual({});
  });
});

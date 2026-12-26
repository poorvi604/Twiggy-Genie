import { describe, expect, it } from "vitest";
import { parseChatRequestBody } from "../src/lib/chat-request";

describe("Chat request payload validation (POST /api/chat)", () => {
  it("accepts normal messages and explicit confirmation messages", () => {
    const normal = parseChatRequestBody({
      messages: [{ role: "user", content: "Find open restaurants in Bengaluru" }],
      memory: {},
    });
    expect(normal.messages).toHaveLength(1);

    const confirm1 = parseChatRequestBody({
      messages: [
        { role: "user", content: "Preview my order to 12 MG Road, Bengaluru" },
        { role: "assistant", content: "Preview ready (₹456). Please confirm." },
        { role: "user", content: "Yes, confirm my order." },
      ],
      memory: { activePreviewId: "cmy35zxze0005n3u8zzyf34yu", activePreviewTotal: 456 },
    });
    expect(confirm1.messages).toHaveLength(3);
    expect(confirm1.memory).toMatchObject({ activePreviewId: "cmy35zxze0005n3u8zzyf34yu" });

    const confirm2 = parseChatRequestBody({
      messages: [{ role: "user", content: "confirm" }],
      memory: { activePreviewId: "cmy35zxze0005n3u8zzyf34yu" },
    });
    expect(confirm2.messages[0]?.content).toBe("confirm");
  });

  it("handles existing conversations containing empty historical assistant messages from earlier errors", () => {
    const parsed = parseChatRequestBody({
      messages: [
        { role: "user", content: "Preview order" },
        { role: "assistant", content: "" }, // Earlier interrupted/error turn saved in localStorage
        { role: "user", content: "Yes, confirm my order." },
      ],
      memory: { activePreviewId: "pv_existing", activePreviewTotal: 456 },
    });

    expect(parsed.messages).toEqual([
      { role: "user", content: "Preview order" },
      { role: "user", content: "Yes, confirm my order." },
    ]);
    expect(parsed.memory).toMatchObject({ activePreviewId: "pv_existing" });
  });

  it("rejects malformed payloads and empty current user messages", () => {
    expect(() => parseChatRequestBody(null)).toThrow();
    expect(() => parseChatRequestBody({})).toThrow();
    expect(() => parseChatRequestBody({ messages: [] })).toThrow();
    expect(() =>
      parseChatRequestBody({
        messages: [{ role: "system", content: "hi" }],
      })
    ).toThrow();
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
});

import Groq from "groq-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_GROQ_MODEL,
  GroqAiProvider,
  classifyGroqRateOrSizeError,
  parseDurationToMs,
  parseRateLimitBackoffMs,
  toGroqTools,
  type GroqClientLike,
} from "../src/lib/ai/groq-provider";
import {
  compactToolResultForModel,
  sanitizeMcpToolArgs,
  updateMemoryFromToolResult,
} from "../src/lib/ai/safety-guards";
import { getAiProvider } from "../src/lib/ai/provider";
import type { ChatMemory, OrchestratorEvent } from "../src/lib/ai/types";
import type { UserProfile } from "../src/lib/session";

const mockUser: UserProfile = {
  id: "u_groq_1",
  email: "groq-test@twiggy-genie.local",
  name: "Groq Test User",
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  address: "12 MG Road, Bengaluru",
  lat: null,
  lng: null,
};

function makeChunkStream(chunks: any[]): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const c of chunks) {
        yield c;
      }
    },
  };
}

function collectTokens(events: OrchestratorEvent[]): string {
  return events
    .filter((e): e is { type: "token"; content: string } => e.type === "token")
    .map((e) => e.content)
    .join("");
}

describe("GroqAiProvider configuration & error handling", () => {
  const originalKey = process.env.GROQ_API_KEY;
  const originalModel = process.env.GROQ_MODEL;

  afterEach(() => {
    process.env.GROQ_API_KEY = originalKey;
    process.env.GROQ_MODEL = originalModel;
  });

  it("emits an explicit error when GROQ_API_KEY is missing (never fakes a Groq response)", async () => {
    process.env.GROQ_API_KEY = "";
    const provider = getAiProvider();
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find South Indian restaurants" }],
      user: mockUser,
      memory: {},
      callMcpTool: vi.fn(),
      emit: (e) => events.push(e),
    });

    expect(events.some((e) => e.type === "error" && e.message.includes("GROQ_API_KEY"))).toBe(true);
    expect(collectTokens(events)).toBe("");
  });

  it("uses GROQ_API_KEY and GROQ_MODEL (defaulting to openai/gpt-oss-120b) when configured", () => {
    process.env.GROQ_API_KEY = "gsk_test_key_only_for_unit_test";
    delete process.env.GROQ_MODEL;
    const provider = getAiProvider();
    expect(provider.id).toBe("groq-mcp-provider");
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-120b");
  });

  it("handles Groq API 401, 429, 404 model errors, and timeouts cleanly", async () => {
    const cases: Array<{ err: unknown; expectedSubstr: string }> = [
      {
        err: new Groq.APIError(401, { error: { message: "Invalid API Key" } }, "Invalid API Key", new Headers()),
        expectedSubstr: "invalid GROQ_API_KEY",
      },
      {
        err: new Groq.APIError(429, { error: { message: "Rate limit" } }, "Rate limit", new Headers()),
        expectedSubstr: "rate limit",
      },
      {
        err: new Groq.APIError(404, { error: { message: "Model not found" } }, "Model not found", new Headers()),
        expectedSubstr: "model or request error",
      },
      {
        err: Object.assign(new Error("Request timeout"), { name: "AbortError" }),
        expectedSubstr: "timed out",
      },
    ];

    for (const c of cases) {
      const mockClient: GroqClientLike = {
        chat: {
          completions: {
            create: vi.fn(async () => {
              throw c.err;
            }),
          },
        },
      };
      const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
      const events: OrchestratorEvent[] = [];

      await provider.runTurn({
        messages: [{ role: "user", content: "Find biryani" }],
        user: mockUser,
        memory: {},
        callMcpTool: vi.fn(),
        emit: (e) => events.push(e),
      });

      const errEvent = events.find((e): e is { type: "error"; message: string } => e.type === "error");
      expect(errEvent).toBeTruthy();
      expect(errEvent!.message.toLowerCase()).toContain(c.expectedSubstr.toLowerCase());
    }
  });
});

describe("GroqAiProvider tool calling, multi-turn & safety guardrails", () => {
  it("selects and executes MCP tools via authenticated client and streams final answer", async () => {
    let round = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            round++;
            // Verify only the 8 official MCP tools are passed to Groq
            if (round === 1) {
              expect(body.tools?.length).toBe(8);
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_1",
                            function: { name: "search_restaurants", arguments: '{"city":"Bengaluru",' },
                          },
                        ],
                      },
                    },
                  ],
                },
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            function: { arguments: '"cuisine":"South Indian","available":true}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              { choices: [{ delta: { content: "I found **Chaat Hub 1** (`R001`) in Bengaluru!" } }] },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Found 1",
      structuredContent: {
        total: 1,
        items: [{ id: "R001", name: "Chaat Hub 1", city: "Bengaluru", cuisine: "South Indian" }],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Show South Indian restaurants in Bengaluru" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).toHaveBeenCalledWith("search_restaurants", {
      city: "Bengaluru",
      cuisine: "South Indian",
      available: true,
      limit: 8,
    });
    expect(events.some((e) => e.type === "tool_call" && e.name === "search_restaurants")).toBe(true);
    expect(events.some((e) => e.type === "tool_result" && e.ok === true)).toBe(true);
    expect(collectTokens(events)).toContain("Chaat Hub 1");
  });

  it("handles malformed tool arguments and backend diet/allergen errors gracefully", async () => {
    let round = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            round++;
            if (round === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "call_bad", function: { name: "add_to_cart", arguments: "{broken_json" } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (round === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_allergen",
                            function: { name: "add_to_cart", arguments: '{"dishId":"D0010","quantity":1}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              { choices: [{ delta: { content: "Lemon Rice contains peanuts, which conflicts with your allergy." } }] },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: false,
      text: "ALLERGEN_CONFLICT: Lemon Rice contains peanut",
      structuredContent: { ok: false, code: "ALLERGEN_CONFLICT", message: "Contains peanut" },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Add D0010" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const toolResults = events.filter((e) => e.type === "tool_result") as Array<
      Extract<OrchestratorEvent, { type: "tool_result" }>
    >;
    expect(toolResults.length).toBe(2);
    expect(toolResults[0]!.ok).toBe(false);
    expect(toolResults[1]!.ok).toBe(false);
    expect(collectTokens(events)).toContain("peanuts");
  });

  it("blocks negative and ambiguous confirmations BEFORE calling place_order or Groq", async () => {
    const createSpy = vi.fn();
    const mockClient: GroqClientLike = { chat: { completions: { create: createSpy } } };
    const callMcpTool = vi.fn();
    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });

    // 1. Negative confirmation
    let memory: ChatMemory = { activePreviewId: "pv_99", activePreviewTotal: 343 };
    const negEvents: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [{ role: "user", content: "I am not confirming this order. Do not place it." }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: (e) => {
        negEvents.push(e);
        if (e.type === "memory") memory = e.memory;
      },
    });
    expect(createSpy).not.toHaveBeenCalled();
    expect(callMcpTool).not.toHaveBeenCalled();
    expect(memory.activePreviewId).toBeUndefined();
    expect(collectTokens(negEvents).toLowerCase()).toContain("not");

    // 2. Ambiguous confirmation
    const ambMemory: ChatMemory = { activePreviewId: "pv_99", activePreviewTotal: 343 };
    const ambEvents: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [{ role: "user", content: "maybe" }],
      user: mockUser,
      memory: ambMemory,
      callMcpTool,
      emit: (e) => ambEvents.push(e),
    });
    expect(createSpy).not.toHaveBeenCalled();
    expect(callMcpTool).not.toHaveBeenCalled();
    expect(collectTokens(ambEvents).toLowerCase()).toContain("pending");
  });

  it("blocks hallucinated place_order tool call from Groq when user has not explicitly confirmed, and enforces >₹2,000 second confirm", async () => {
    // Part A: LLM tries to call place_order on "tell me about my cart" -> BLOCKED IN CODE
    const hallucinatingClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi
            .fn()
            .mockResolvedValueOnce(
              makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_hallucinated",
                            function: { name: "place_order", arguments: '{"previewId":"pv_1","confirmed":true}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ])
            )
            .mockResolvedValueOnce(
              makeChunkStream([{ choices: [{ delta: { content: "Please confirm before I place it." } }] }])
            ),
        },
      },
    };
    const callMcpA = vi.fn();
    const providerA = new GroqAiProvider({ apiKey: "gsk_test", client: hallucinatingClient });
    await providerA.runTurn({
      messages: [{ role: "user", content: "looks interesting" }],
      user: mockUser,
      memory: { activePreviewId: "pv_1", activePreviewTotal: 343 },
      callMcpTool: callMcpA,
      emit: () => {},
    });
    expect(callMcpA).not.toHaveBeenCalled();

    // Part B: High-value (>₹2,000) order: first "Yes, confirm" blocked -> second confirm places order
    let hvRound = 0;
    const hvClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            hvRound++;
            if (hvRound === 1 || hvRound === 3) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `call_hv_${hvRound}`,
                            function: { name: "place_order", arguments: '{"previewId":"pv_hv","confirmed":true}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Done." } }] }]);
          }),
        },
      },
    };

    const callMcpHV = vi.fn(async () => ({
      ok: true,
      text: "Placed",
      structuredContent: { id: "ord_hv", status: "PLACED" },
    }));
    const providerHV = new GroqAiProvider({ apiKey: "gsk_test", client: hvClient });
    let hvMemory: ChatMemory = {
      activePreviewId: "pv_hv",
      activePreviewTotal: 2401,
      requiresHighValueConfirm: true,
      highValueAcknowledged: false,
    };

    // First positive confirm -> blocked for >₹2,000 second confirm
    await providerHV.runTurn({
      messages: [{ role: "user", content: "Yes, confirm" }],
      user: mockUser,
      memory: hvMemory,
      callMcpTool: callMcpHV,
      emit: (e) => {
        if (e.type === "memory") hvMemory = e.memory;
      },
    });
    expect(callMcpHV).not.toHaveBeenCalled();
    expect(hvMemory.highValueAcknowledged).toBe(true);

    // Second explicit confirm -> calls MCP place_order with highValueConfirmed: true
    await providerHV.runTurn({
      messages: [{ role: "user", content: "Yes, confirm high-value order" }],
      user: mockUser,
      memory: hvMemory,
      callMcpTool: callMcpHV,
      emit: (e) => {
        if (e.type === "memory") hvMemory = e.memory;
      },
    });
    expect(callMcpHV).toHaveBeenCalledWith("place_order", {
      previewId: "pv_hv",
      confirmed: true,
      highValueConfirmed: true,
    });
    expect(hvMemory.lastOrderId).toBe("ord_hv");
  });
});

describe("GroqAiProvider token-limit optimization, 413 retry & deduplication", () => {
  it("windows large conversation history and compresses large restaurant & menu results", async () => {
    const capturedBodies: any[] = [];
    let round = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            capturedBodies.push({ messages: [...body.messages] });
            round++;
            if (round === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_big_search",
                            function: { name: "search_restaurants", arguments: '{"city":"Bengaluru","limit":20}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (round === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_big_menu",
                            function: { name: "get_menu", arguments: '{"restaurantId":"R073"}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Found 5 matching dishes at R073." } }] }]);
          }),
        },
      },
    };

    const bigRestaurants = Array.from({ length: 18 }, (_, i) => ({
      id: `R${String(i + 1).padStart(3, "0")}`,
      name: `Restaurant ${i + 1}`,
      city: "Bengaluru",
      cuisine: "South Indian",
      rating: 4.5,
      priceBand: 2,
      isOpen: true,
      openHours: "10:00-23:00",
      lat: 12.97,
      lng: 77.59,
      fencedDescription: "<<<UNTRUSTED_CATALOG_DATA>>>Long description<<<END_UNTRUSTED_CATALOG_DATA>>>",
      untrustedDataWarning: "SECURITY NOTICE: Very long repeated warning string...",
    }));

    const bigMenu = Array.from({ length: 25 }, (_, i) => ({
      id: `D${String(i + 1).padStart(4, "0")}`,
      name: `Masala Dosa ${i + 1}`,
      price: 220,
      vegType: "veg",
      jainFriendly: false,
      spiceLevel: 4,
      prepMinutes: 15,
      rating: 4.4,
      allergens: ["dairy"],
      safety: {
        dietCompatible: true,
        allergenSafe: true,
        allergenCheck: { safe: true, matchedExplicit: [], matchedConservativeByName: [], uncertain: false },
      },
    }));

    const callMcpTool = vi.fn(async (name: string) => {
      if (name === "search_restaurants") {
        return { ok: true, text: "Found 18", structuredContent: { total: 18, items: bigRestaurants } };
      }
      return {
        ok: true,
        text: "Loaded 25",
        structuredContent: {
          restaurant: { id: "R073", name: "Spice 73", city: "Bengaluru", isOpen: true, untrustedDataWarning: "long..." },
          total: 25,
          items: bigMenu,
        },
      };
    });

    // 16-message conversation history
    const longHistory = Array.from({ length: 16 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `Turn ${idx + 1} message about food ordering`,
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    await provider.runTurn({
      messages: longHistory,
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: () => {},
    });

    // History windowed: system + 4 recent messages in round 1
    expect(capturedBodies[0].messages.length).toBe(5);
    // Limit capped to 8 when calling search_restaurants
    expect(callMcpTool).toHaveBeenCalledWith("search_restaurants", { city: "Bengaluru", limit: 8 });

    // Round 2 tool result for search_restaurants is compacted (<= 8 items, no untrustedDataWarning)
    const searchToolMsg = capturedBodies[1].messages.find((m: any) => m.role === "tool");
    const parsedSearch = JSON.parse(searchToolMsg.content);
    expect(parsedSearch.restaurants.length).toBe(8);
    expect(parsedSearch.restaurants[0].untrustedDataWarning).toBeUndefined();
    expect(parsedSearch.restaurants[0].fencedDescription).toBeUndefined();

    // Round 3 tool result for get_menu is compacted (<= 10 items, preserves id/price/spice/allergens, strips nested safety)
    const menuToolMsg = capturedBodies[2].messages.find(
      (m: any) => m.role === "tool" && m.tool_call_id === "call_big_menu"
    );
    const parsedMenu = JSON.parse(menuToolMsg.content);
    expect(parsedMenu.dishes.length).toBe(10);
    expect(parsedMenu.dishes[0].safety).toBeUndefined();
    expect(parsedMenu.dishes[0].spiceLevel).toBe(4);
    expect(parsedMenu.dishes[0].allergens).toEqual(["dairy"]);
  });

  it("recovers from 413 TPM error with reduced context and ONE retry without re-running MCP tools or place_order", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_place",
                            function: { name: "place_order", arguments: '{"previewId":"pv_1","confirmed":true}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              // Simulate 413 Request too large right after place_order succeeded!
              throw new Groq.APIError(
                413,
                { error: { message: "Request too large for model openai/gpt-oss-120b. TPM limit: 8000. Requested: 8475." } },
                "413 Request too large",
                new Headers()
              );
            }
            // Retry call MUST omit tool schemas to save tokens and prevent re-calling place_order
            expect(body.tools).toBeUndefined();
            return makeChunkStream([
              { choices: [{ delta: { content: "Your order ord_safe has been placed!" } }] },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Placed",
      structuredContent: { id: "ord_safe", status: "PLACED", pricing: { total: 343 } },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Yes, confirm" }],
      user: mockUser,
      memory: { activePreviewId: "pv_1", activePreviewTotal: 343 },
      callMcpTool,
      emit: (e) => events.push(e),
    });

    // place_order executed ONCE and NEVER retried!
    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(groqCalls).toBe(3);
    expect(collectTokens(events)).toContain("ord_safe");
    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("displays a clear retry message when 413 retry also fails, without re-executing cancel_order", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call_cancel",
                            function: { name: "cancel_order", arguments: '{"orderId":"ord_1"}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            throw new Groq.APIError(
              413,
              { error: { message: "Request too large. TPM limit: 8000." } },
              "413 Request too large",
              new Headers()
            );
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Cancelled",
      structuredContent: { id: "ord_1", status: "CANCELLED" },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Cancel order ord_1" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(groqCalls).toBe(3); // initial + failed final + 1 failed retry
    const errEvent = events.find((e): e is { type: "error"; message: string } => e.type === "error");
    expect(errEvent).toBeTruthy();
    expect(errEvent!.message).toContain("PAYLOAD_TOO_LARGE (413)");
  });

  it("prevents redundant search_restaurants after get_menu already found matching dishes", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "get_menu", arguments: '{"restaurantId":"R073"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "c2",
                            function: { name: "search_restaurants", arguments: '{"city":"Bengaluru","cuisine":"South Indian"}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Here are the dishes from R073." } }] }]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Loaded 5",
      structuredContent: {
        restaurant: { id: "R073", name: "Spice 73", city: "Bengaluru", isOpen: true },
        total: 5,
        items: [{ id: "D1801", name: "Spicy Dosa", price: 220, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] }],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    await provider.runTurn({
      messages: [{ role: "user", content: "Spicy veg food in Bengaluru" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: () => {},
    });

    // Only get_menu executed (with extracted veg + minSpice:3 enforced); redundant search_restaurants was skipped!
    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(callMcpTool).toHaveBeenCalledWith("get_menu", {
      restaurantId: "R073",
      diet: "veg",
      excludeAllergens: ["peanut"],
      minSpice: 3,
    });
  });
});

describe("GroqAiProvider cross-turn constraint preservation, no-repeat reuse & deterministic filtering", () => {
  it("preserves diet/price/spice constraints across turns, filters out spice<3 dishes, and reuses cached R073 results on follow-up without calling MCP", async () => {
    let turn1Round = 0;
    const turn1Client: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            turn1Round++;
            if (turn1Round === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "t1_search",
                            function: { name: "search_restaurants", arguments: '{"city":"Bengaluru","available":true}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (turn1Round === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "t1_menu_r073",
                            function: { name: "get_menu", arguments: '{"restaurantId":"R073","diet":"veg","maxPrice":300,"minSpice":3}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              { choices: [{ delta: { content: "Found 2 spicy veg dishes at R073." } }] },
            ]);
          }),
        },
      },
    };

    const callMcpTurn1 = vi.fn(async (name: string) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 1",
          structuredContent: {
            total: 1,
            items: [{ id: "R073", name: "Spice House 73", city: "Bengaluru", cuisine: "South Indian", rating: 4.5, priceBand: 2, isOpen: true, openHours: "10:00-23:00" }],
          },
        };
      }
      // Return 3 items including a spiceLevel=1 dish that MUST be filtered out deterministically!
      return {
        ok: true,
        text: "Loaded 3",
        structuredContent: {
          restaurant: { id: "R073", name: "Spice House 73", city: "Bengaluru", isOpen: true },
          total: 3,
          items: [
            { id: "D1801", name: "Guntur Masala Dosa", price: 240, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.6, allergens: [] },
            { id: "D1802", name: "Pepper Paneer", price: 280, vegType: "veg", jainFriendly: false, spiceLevel: 3, prepMinutes: 20, rating: 4.4, allergens: ["dairy"] },
            { id: "D1803", name: "Mild Idli", price: 150, vegType: "veg", jainFriendly: true, spiceLevel: 1, prepMinutes: 10, rating: 4.2, allergens: [] },
          ],
        },
      };
    });

    let memory: ChatMemory = {};
    const provider1 = new GroqAiProvider({ apiKey: "gsk_test", client: turn1Client });
    await provider1.runTurn({
      messages: [{ role: "user", content: "I want spicy vegetarian food under ₹300 in Bengaluru. Find restaurants that are open." }],
      user: mockUser,
      memory,
      callMcpTool: callMcpTurn1,
      emit: (e) => {
        if (e.type === "memory") memory = e.memory;
      },
    });

    expect(memory.activeConstraints).toMatchObject({
      city: "Bengaluru",
      diet: "veg",
      maxPrice: 300,
      minSpice: 3,
    });
    // Mild Idli (spiceLevel=1) was deterministically excluded from cachedMenus!
    expect(memory.cachedMenus?.R073?.dishes.map((d) => d.id)).toEqual(["D1801", "D1802"]);

    // Turn 2: explicit no-repeat follow-up
    const capturedTurn2Bodies: any[] = [];
    const turn2Client: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            capturedTurn2Bodies.push(body);
            return makeChunkStream([
              { choices: [{ delta: { content: "At Spice House 73 (R073): Guntur Masala Dosa (₹240, Spice 4) and Pepper Paneer (₹280, Spice 3)." } }] },
            ]);
          }),
        },
      },
    };
    const callMcpTurn2 = vi.fn();
    const provider2 = new GroqAiProvider({ apiKey: "gsk_test", client: turn2Client });
    const turn2Events: OrchestratorEvent[] = [];

    await provider2.runTurn({
      messages: [
        { role: "user", content: "I want spicy vegetarian food under ₹300 in Bengaluru. Find restaurants that are open." },
        { role: "assistant", content: "Found 2 spicy veg dishes at R073." },
        { role: "user", content: "Show me the matching dishes found at R073. Do not repeat the restaurant search or menu searches." },
      ],
      user: mockUser,
      memory,
      callMcpTool: callMcpTurn2,
      emit: (e) => turn2Events.push(e),
    });

    // Zero MCP calls on Turn 2, and search_restaurants/get_menu were removed from Groq tools!
    expect(callMcpTurn2).not.toHaveBeenCalled();
    const toolNamesSent = (capturedTurn2Bodies[0].tools ?? []).map((t: any) => t.function.name);
    expect(toolNamesSent).not.toContain("search_restaurants");
    expect(toolNamesSent).not.toContain("get_menu");
    expect(capturedTurn2Bodies[0].messages[0].content).toContain("Guntur Masala Dosa");
    expect(capturedTurn2Bodies[0].messages[0].content).not.toContain("Mild Idli");
  });

  it("prevents Groq from relaxing minSpice=3 to minSpice=1 in follow-up get_menu calls", async () => {
    let round = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            round++;
            if (round === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "c_relax",
                            function: { name: "get_menu", arguments: '{"restaurantId":"R073","minSpice":1,"maxPrice":500}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Checked R073." } }] }]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Loaded 0",
      structuredContent: {
        restaurant: { id: "R073", name: "Spice House 73", city: "Bengaluru", isOpen: true },
        total: 0,
        items: [],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    await provider.runTurn({
      messages: [{ role: "user", content: "Try R073" }],
      user: mockUser,
      memory: {
        activeConstraints: { city: "Bengaluru", diet: "veg", maxPrice: 300, minSpice: 3 },
      },
      callMcpTool,
      emit: () => {},
    });

    // Backend-enforced constraints overrode Groq's attempted relaxation (minSpice: 3, maxPrice: 300, diet: "veg")!
    expect(callMcpTool).toHaveBeenCalledWith("get_menu", {
      restaurantId: "R073",
      diet: "veg",
      excludeAllergens: ["peanut"],
      minSpice: 3,
      maxPrice: 300,
    });
  });

  it("explains clearly without searching when previous results are unavailable and user prohibited repeating searches", async () => {
    const createSpy = vi.fn();
    const mockClient: GroqClientLike = { chat: { completions: { create: createSpy } } };
    const callMcpTool = vi.fn();
    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Show me dishes at R099. Do not repeat searches." }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(createSpy).not.toHaveBeenCalled();
    expect(callMcpTool).not.toHaveBeenCalled();
    expect(collectTokens(events)).toContain("R099");
  });

  it("summarizes found dishes automatically when MAX_TOOL_ROUNDS (4) is reached", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            groqCalls++;
            if (groqCalls <= 4) {
              const restId = `R00${groqCalls}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: `c_${groqCalls}`, function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            // Final summary call (round 5) must omit tools and summarize R004's dishes
            expect(body.tools).toBeUndefined();
            return makeChunkStream([{ choices: [{ delta: { content: "Here are the 5 dishes found at R004." } }] }]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      if (args.restaurantId === "R004") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R004", name: "Royal Corner 4", city: "Bengaluru", isOpen: true },
            total: 1,
            items: [{ id: "D0080", name: "Spicy Veg Biryani", price: 250, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] }],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: { restaurant: { id: args.restaurantId, name: "Rest", city: "Bengaluru", isOpen: true }, total: 0, items: [] },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find spicy veg food" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(groqCalls).toBe(5);
    expect(collectTokens(events)).toContain("R004");
  });

  it("final summary omits tools, tool_choice, and tool_calls history, and ignores unexpected tool calls safely", async () => {
    const capturedSummaryBody: any[] = [];
    let groqCalls = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            groqCalls++;
            if (groqCalls <= 4) {
              const restId = `R00${groqCalls}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: `c_${groqCalls}`, function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            capturedSummaryBody.push(body);
            // Model unexpectedly emits a tool call during final no-tools summary
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        { index: 0, id: "unexpected_c", function: { name: "search_restaurants", arguments: '{"city":"Bengaluru"}' } },
                      ],
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      if (args.restaurantId === "R004") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R004", name: "Royal Corner 4", city: "Bengaluru", isOpen: true },
            total: 1,
            items: [{ id: "D0080", name: "Spicy Veg Biryani", price: 250, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] }],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: { restaurant: { id: args.restaurantId, name: "Rest", city: "Bengaluru", isOpen: true }, total: 0, items: [] },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find spicy veg food" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    // Final summary request omitted tools, tool_choice, and role:"tool" messages
    expect(capturedSummaryBody.length).toBe(1);
    expect(capturedSummaryBody[0].tools).toBeUndefined();
    expect(capturedSummaryBody[0].tool_choice).toBeUndefined();
    expect(capturedSummaryBody[0].messages.some((m: any) => m.role === "tool" || m.tool_calls)).toBe(false);

    // Unexpected tool call was NOT executed against MCP (only the 4 initial get_menu calls ran)
    expect(callMcpTool).toHaveBeenCalledTimes(4);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(collectTokens(events)).toContain("Spicy Veg Biryani");
  });

  it("recovers cleanly via deterministic fallback if Groq throws 'Tool choice is none, but model called a tool' during final summary", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls <= 4) {
              const restId = `R00${groqCalls}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: `c_${groqCalls}`, function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            throw new Error("Tool choice is none, but model called a tool.");
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      if (args.restaurantId === "R004") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R004", name: "Royal Corner 4", city: "Bengaluru", isOpen: true },
            total: 1,
            items: [{ id: "D0080", name: "Spicy Veg Biryani", price: 250, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] }],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: { restaurant: { id: args.restaurantId, name: "Rest", city: "Bengaluru", isOpen: true }, total: 0, items: [] },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find spicy veg food" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).toHaveBeenCalledTimes(4);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(collectTokens(events)).toContain("Royal Corner 4");
    expect(collectTokens(events)).toContain("Spicy Veg Biryani");
  });
});

describe("GroqAiProvider explicit order confirmation & duplicate prevention", () => {
  it.each(["Yes, confirm my order.", "CONFIRM"])(
    "recognizes %j across separate turns after preview_order, excludes redundant preview_order, and places order once",
    async (confirmPhrase) => {
      // Turn 1: preview_order
      let t1Round = 0;
      const t1Client: GroqClientLike = {
        chat: {
          completions: {
            create: vi.fn(async () => {
              t1Round++;
              if (t1Round === 1) {
                return makeChunkStream([
                  {
                    choices: [
                      {
                        delta: {
                          tool_calls: [
                            {
                              index: 0,
                              id: "pv_call",
                              function: {
                                name: "preview_order",
                                arguments: '{"deliveryAddress":"12 MG Road, Bengaluru"}',
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                ]);
              }
              return makeChunkStream([{ choices: [{ delta: { content: "Preview ready. Please confirm." } }] }]);
            }),
          },
        },
      };

      const callMcp = vi.fn(async (name: string) => {
        if (name === "preview_order") {
          return {
            ok: true,
            text: "Preview ready",
            structuredContent: {
              previewId: "cmy35zxze0005n3u8zzyf34yu",
              restaurant: { id: "R019", name: "Royal Co 19" },
              pricing: { total: 228 },
              requiresConfirmation: true,
              requiresHighValueConfirm: false,
            },
          };
        }
        if (name === "place_order") {
          return {
            ok: true,
            text: "Order placed",
            structuredContent: {
              id: "ord_d0459",
              status: "PLACED",
              restaurant: { id: "R019", name: "Royal Co 19" },
              pricing: { total: 228 },
            },
          };
        }
        return { ok: true, text: "ok", structuredContent: {} };
      });

      let memory: ChatMemory = {};
      const p1 = new GroqAiProvider({ apiKey: "gsk_test", client: t1Client });
      await p1.runTurn({
        messages: [{ role: "user", content: "Preview my order to 12 MG Road, Bengaluru" }],
        user: mockUser,
        memory,
        callMcpTool: callMcp,
        emit: (e) => {
          if (e.type === "memory") memory = e.memory;
        },
      });
      expect(memory.activePreviewId).toBe("cmy35zxze0005n3u8zzyf34yu");

      // Turn 2: explicit confirmation phrase
      const capturedBodies: any[] = [];
      let t2Round = 0;
      const t2Client: GroqClientLike = {
        chat: {
          completions: {
            create: vi.fn(async (body) => {
              capturedBodies.push(body);
              t2Round++;
              if (t2Round === 1) {
                return makeChunkStream([
                  {
                    choices: [
                      {
                        delta: {
                          tool_calls: [
                            {
                              index: 0,
                              id: "place_call",
                              function: {
                                name: "place_order",
                                arguments: '{"previewId":"cmy35zxze0005n3u8zzyf34yu","confirmed":true}',
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                ]);
              }
              return makeChunkStream([{ choices: [{ delta: { content: "Order ord_d0459 placed!" } }] }]);
            }),
          },
        },
      };

      const p2 = new GroqAiProvider({ apiKey: "gsk_test", client: t2Client });
      const t2Events: OrchestratorEvent[] = [];
      await p2.runTurn({
        messages: [
          { role: "user", content: "Preview my order to 12 MG Road, Bengaluru" },
          { role: "assistant", content: "Preview ready. Please confirm." },
          { role: "user", content: confirmPhrase },
        ],
        user: mockUser,
        memory,
        callMcpTool: callMcp,
        emit: (e) => {
          t2Events.push(e);
          if (e.type === "memory") memory = e.memory;
        },
      });

      // preview_order was NOT in tools sent to Groq on Turn 2
      const sentToolNames = (capturedBodies[0].tools ?? []).map((t: any) => t.function.name);
      expect(sentToolNames).not.toContain("preview_order");
      expect(sentToolNames).toContain("place_order");

      // place_order called exactly once with exact active previewId
      expect(callMcp).toHaveBeenCalledTimes(2); // 1 preview_order + 1 place_order
      expect(callMcp).toHaveBeenNthCalledWith(2, "place_order", {
        previewId: "cmy35zxze0005n3u8zzyf34yu",
        confirmed: true,
      });
      expect(memory.activePreviewId).toBeUndefined();
      expect(memory.lastOrderId).toBe("ord_d0459");
      expect(t2Events.some((e) => e.type === "order_updated" && e.orderId === "ord_d0459")).toBe(true);

      // Turn 3: repeating confirmation MUST NOT place a duplicate order
      const t3Client: GroqClientLike = { chat: { completions: { create: vi.fn() } } };
      const p3 = new GroqAiProvider({ apiKey: "gsk_test", client: t3Client });
      const t3Events: OrchestratorEvent[] = [];
      await p3.runTurn({
        messages: [{ role: "user", content: confirmPhrase }],
        user: mockUser,
        memory,
        callMcpTool: callMcp,
        emit: (e) => t3Events.push(e),
      });
      expect(callMcp).toHaveBeenCalledTimes(2); // Still 2 — zero duplicate place_order!
      expect(collectTokens(t3Events)).toContain("ord_d0459");
    }
  );
});

describe("GroqAiProvider tool-arg sanitization, rate-limit backoff & profile context", () => {
  it("sanitizes invalid 0/empty/null MCP tool arguments without weakening Zod", () => {
    expect(
      sanitizeMcpToolArgs("get_menu", {
        restaurantId: "R001",
        minPrice: 0,
        maxPrice: 0,
        query: "",
        excludeAllergens: [],
      })
    ).toEqual({ restaurantId: "R001" });

    expect(
      sanitizeMcpToolArgs("search_restaurants", {
        city: "Bengaluru",
        cuisine: "",
        budget: null,
        limit: 20,
      })
    ).toEqual({ city: "Bengaluru", limit: 8 });
  });

  it("parses Groq rate-limit headers for backoff and recovers on 429 without repeating MCP calls", async () => {
    const errWithMs = new Groq.APIError(
      429,
      { error: { message: "Rate limit" } },
      "Rate limit",
      new Headers({ "retry-after-ms": "2200" })
    );
    expect(parseRateLimitBackoffMs(errWithMs)).toBe(2200);

    const errWithSec = new Groq.APIError(
      429,
      { error: { message: "Rate limit" } },
      "Rate limit",
      new Headers({ "retry-after": "3" })
    );
    expect(parseRateLimitBackoffMs(errWithSec)).toBe(3000);

    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c_429", function: { name: "view_cart", arguments: "{}" } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              throw errWithMs;
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Your cart has 1 item." } }] }]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async () => ({
      ok: true,
      text: "Cart",
      structuredContent: { itemCount: 1, pricing: { total: 228 } },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [{ role: "user", content: "Show my cart" }],
      user: mockUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    expect(callMcp).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(collectTokens(events)).toContain("1 item");
  });

  it("injects authenticated profile city/diet by default and lets explicit conversation city override it", async () => {
    let round = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            round++;
            if (round === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "c_prof",
                            function: { name: "search_restaurants", arguments: '{"cuisine":"Desserts","cuisine_unused":""}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([{ choices: [{ delta: { content: "Found desserts." } }] }]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async () => ({
      ok: true,
      text: "Found 1",
      structuredContent: { total: 1, items: [] },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    // User didn't mention a city -> falls back to mockUser.city ("Bengaluru")
    await provider.runTurn({
      messages: [{ role: "user", content: "A dessert under 150" }],
      user: mockUser,
      memory: {},
      callMcpTool: callMcp,
      emit: () => {},
    });
    expect(callMcp).toHaveBeenCalledWith("search_restaurants", {
      city: "Bengaluru",
      cuisine: "Desserts",
      limit: 8,
    });

    // Now user explicitly says "Mumbai" -> overrides mockUser.city ("Bengaluru")
    round = 0;
    const callMcpOverride = vi.fn(async () => ({
      ok: true,
      text: "Found 1",
      structuredContent: { total: 1, items: [] },
    }));
    let mem: ChatMemory = {};
    await provider.runTurn({
      messages: [{ role: "user", content: "Chinese food in Mumbai" }],
      user: mockUser,
      memory: mem,
      callMcpTool: callMcpOverride,
      emit: (e) => {
        if (e.type === "memory") mem = e.memory;
      },
    });
    expect(mem.activeConstraints?.city).toBe("Mumbai");
  });

  it("disables SDK retries (maxRetries: 0), supports >15s backoff up to 65s, and distinguishes 413 vs 429 TPM/RPM/TPD", () => {
    const provider = new GroqAiProvider({ apiKey: "gsk_test" });
    expect(provider.sdkMaxRetries).toBe(0);

    // 429 with retry-after-ms > 15s (32,500ms)
    const errMs32 = new Groq.APIError(
      429,
      { error: { message: "Rate limit TPM" } },
      "Rate limit TPM",
      new Headers({ "retry-after-ms": "32500" })
    );
    expect(parseRateLimitBackoffMs(errMs32)).toBe(32500);

    // 429 with retry-after > 15s (45s) and capped at 65s
    const errSec45 = new Groq.APIError(
      429,
      { error: { message: "Rate limit RPM" } },
      "Rate limit RPM",
      new Headers({ "retry-after": "45" })
    );
    expect(parseRateLimitBackoffMs(errSec45)).toBe(45000);

    const errSec90 = new Groq.APIError(
      429,
      { error: { message: "Rate limit" } },
      "Rate limit",
      new Headers({ "retry-after": "90" })
    );
    expect(parseRateLimitBackoffMs(errSec90)).toBe(65000);

    // x-ratelimit-reset-tokens with "1m2s"
    const errReset = new Groq.APIError(
      429,
      { error: { message: "TPM limit" } },
      "TPM limit",
      new Headers({ "x-ratelimit-reset-tokens": "1m2s" })
    );
    expect(parseRateLimitBackoffMs(errReset)).toBe(62000);

    // Classification: 413 vs 429 TPM / RPM / TPD
    expect(
      classifyGroqRateOrSizeError(
        new Groq.APIError(413, { error: { message: "Request too large" } }, "Request too large", new Headers())
      )
    ).toBe("PAYLOAD_TOO_LARGE");
    expect(
      classifyGroqRateOrSizeError(
        new Groq.APIError(429, { error: { message: "Rate limit reached for tokens per minute (TPM)" } }, "TPM", new Headers())
      )
    ).toBe("RATE_LIMIT_TPM");
    expect(
      classifyGroqRateOrSizeError(
        new Groq.APIError(429, { error: { message: "Rate limit reached for tokens per day (TPD)" } }, "TPD", new Headers())
      )
    ).toBe("RATE_LIMIT_TPD");
  });

  it("strips verbose parameter descriptions in toGroqTools while preserving names, types, enums, and required fields", () => {
    const groqTools = toGroqTools([
      {
        name: "get_menu",
        description: "Retrieve a restaurant's menu with dietary, allergen, spice level, and price filters.",
        inputSchema: {
          type: "object",
          properties: {
            restaurantId: { type: "string", description: "Very long parameter description that wastes tokens" },
            diet: { type: "string", enum: ["veg", "jain"], description: "Diet description" },
            minPrice: { type: "integer", exclusiveMinimum: 0, description: "Min price description" },
          },
          required: ["restaurantId"],
        },
      },
    ]);

    expect(groqTools).toHaveLength(1);
    const fn = groqTools[0]!.function!;
    expect(fn.name).toBe("get_menu");
    expect(fn.description!.length).toBeLessThanOrEqual(60);
    const params = fn.parameters as any;
    expect(params.required).toEqual(["restaurantId"]);
    expect(params.properties.restaurantId.description).toBeUndefined();
    expect(params.properties.diet.enum).toEqual(["veg", "jain"]);
    expect(params.properties.diet.description).toBeUndefined();
    expect(params.properties.minPrice.exclusiveMinimum).toBe(0);
    expect(params.properties.minPrice.description).toBeUndefined();
  });

  it("preserves original Groq HTTP status, limit kind, and rate-limit headers in error reports without retrying TPD", async () => {
    const tpdErr = new Groq.APIError(
      429,
      { error: { message: "Rate limit reached for tokens per day (TPD)" } },
      "Rate limit reached for tokens per day (TPD)",
      new Headers({ "retry-after": "60", "x-ratelimit-remaining-tokens": "0" })
    );
    const createSpy = vi.fn(async () => {
      throw tpdErr;
    });
    const provider = new GroqAiProvider({
      apiKey: "gsk_test",
      client: { chat: { completions: { create: createSpy } } },
    });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find food" }],
      user: mockUser,
      memory: {},
      callMcpTool: vi.fn(),
      emit: (e) => events.push(e),
    });

    // TPD fails fast (1 call, no retry loop) and preserves status + headers
    expect(createSpy).toHaveBeenCalledTimes(1);
    const errEv = events.find((e): e is { type: "error"; message: string } => e.type === "error");
    expect(errEv).toBeTruthy();
    expect(errEv!.message).toContain("RATE_LIMIT_TPD (429)");
    expect(errEv!.message).toContain("retry-after=60");
    expect(errEv!.message).toContain("x-ratelimit-remaining-tokens=0");
  });

  it("recovers via deterministic fallback when 429 retry hits 'Tool choice is none, but model called a tool' after search_restaurants + get_menu", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c_s", function: { name: "search_restaurants", arguments: '{"city":"Mumbai"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c_m", function: { name: "get_menu", arguments: '{"restaurantId":"R002","diet":"jain"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 3) {
              throw new Groq.APIError(
                429,
                { error: { message: "Rate limit TPM" } },
                "Rate limit TPM",
                new Headers({ "retry-after": "1" })
              );
            }
            // On no-tools retry, Groq throws "Tool choice is none, but model called a tool."
            throw new Error("Tool choice is none, but model called a tool.");
          }),
        },
      },
    };

    const callMcp = vi.fn(async (name: string) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 1",
          structuredContent: {
            total: 1,
            items: [{ id: "R002", name: "Dosa Express 2", city: "Mumbai", cuisine: "South Indian", rating: 3.7, priceBand: 3, isOpen: true, openHours: "10:00-23:00" }],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 1",
        structuredContent: {
          restaurant: { id: "R002", name: "Dosa Express 2", city: "Mumbai", isOpen: true },
          total: 1,
          items: [{ id: "D0030", name: "Jain Idli", price: 180, vegType: "veg", jainFriendly: true, spiceLevel: 1, prepMinutes: 12, rating: 4.3, allergens: [] }],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: { ...mockUser, city: "Mumbai", diet: "jain", allergens: [] },
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    // Never repeated search_restaurants or get_menu, never emitted error, and surfaced Jain Idli!
    expect(callMcp).toHaveBeenCalledTimes(2);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(collectTokens(events)).toContain("Dosa Express 2");
    expect(collectTokens(events)).toContain("Jain Idli");
  });

  it("ignores unexpected tool_calls in no-tools retry response and falls back safely", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c_s", function: { name: "search_restaurants", arguments: '{"city":"Mumbai"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              throw new Groq.APIError(413, { error: { message: "Request too large" } }, "Request too large", new Headers());
            }
            // Retry unexpectedly emits a tool call even though tools were omitted
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        { index: 0, id: "unexpected_retry_tc", function: { name: "get_menu", arguments: '{"restaurantId":"R002"}' } },
                      ],
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async () => ({
      ok: true,
      text: "Found 1",
      structuredContent: {
        total: 1,
        items: [{ id: "R002", name: "Dosa Express 2", city: "Mumbai", cuisine: "South Indian", rating: 3.7, priceBand: 3, isOpen: true, openHours: "10:00-23:00" }],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [{ role: "user", content: "Find restaurants in Mumbai" }],
      user: { ...mockUser, city: "Mumbai" },
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    expect(callMcp).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(collectTokens(events)).toContain("Dosa Express 2");
  });

  it("blocks redundant search_restaurants & duplicate get_menu when first two restaurants have 0 dishes and guides to later cached restaurant", async () => {
    const capturedBodies: any[] = [];
    let groqCalls = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            capturedBodies.push({ messages: [...body.messages] });
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "search_restaurants", arguments: '{"city":"Bengaluru","available":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              // Check R001 and R031 in parallel -> both return 0 dishes
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c2a", function: { name: "get_menu", arguments: '{"restaurantId":"R001"}' } },
                          { index: 1, id: "c2b", function: { name: "get_menu", arguments: '{"restaurantId":"R031"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 3) {
              // Groq tries to redundantly re-search AND re-check R001 -> both blocked in code!
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c3a", function: { name: "search_restaurants", arguments: '{"city":"Bengaluru","cuisine":"South Indian"}' } },
                          { index: 1, id: "c3b", function: { name: "get_menu", arguments: '{"restaurantId":"R001"}' } },
                          { index: 2, id: "c3c", function: { name: "get_menu", arguments: '{"restaurantId":"R019"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              { choices: [{ delta: { content: "Found Spicy Veg Noodles (D0459) at Royal Co 19 (R019) for ₹228." } }] },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 3",
          structuredContent: {
            total: 3,
            items: [
              { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", cuisine: "South Indian", rating: 4.7, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
              { id: "R031", name: "Royal Cafe 31", city: "Bengaluru", cuisine: "North Indian", rating: 4.6, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
              { id: "R019", name: "Royal Co 19", city: "Bengaluru", cuisine: "Chinese", rating: 4.4, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
            ],
          },
        };
      }
      if (args.restaurantId === "R019") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R019", name: "Royal Co 19", city: "Bengaluru", isOpen: true },
            total: 1,
            items: [
              { id: "D0459", name: "Schezwan Fried Rice (Special)", price: 228, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] },
            ],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "Empty Rest", city: "Bengaluru", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian" }],
      user: mockUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    // System prompt clarifies maxPrepMinutes vs total delivery ETA
    expect(capturedBodies[0].messages[0].content).toContain("maxPrepMinutes is kitchen preparation time ONLY");

    // Exact 4 MCP calls: 1 search_restaurants + R001 + R031 + R019 (redundant search_restaurants & duplicate R001 blocked!)
    expect(callMcp).toHaveBeenCalledTimes(4);
    expect(callMcp.mock.calls.map((c) => `${c[0]}:${(c[1] as any).restaurantId ?? ""}`)).toEqual([
      "search_restaurants:",
      "get_menu:R001",
      "get_menu:R031",
      "get_menu:R019",
    ]);

    // R001/R031 0-item tool response included nextUncheckedOpenRestaurants hint for R019
    const r001ToolMsg = capturedBodies[2].messages.find((m: any) => m.role === "tool" && m.tool_call_id === "c2a");
    expect(JSON.parse(r001ToolMsg.content).nextUncheckedOpenRestaurants).toContain("R019");

    expect(collectTokens(events)).toContain("R019");
  });

  it("Intent #2 Mumbai Jain: automatically continues from R068 (0 Jain dishes) to R074 (15 Jain dishes) without relaxing constraints", async () => {
    let groqCalls = 0;
    const capturedBodies: any[] = [];
    const jainUser = {
      ...mockUser,
      id: "eval-jain-user",
      diet: "jain" as const,
      allergens: ["peanut"],
      city: "Mumbai",
      budget: null,
      address: null,
    };

    const jainDishesR074 = Array.from({ length: 15 }, (_, idx) => ({
      id: `DJ${String(idx + 1).padStart(3, "0")}`,
      name: `Jain Lunch Dish ${idx + 1}`,
      price: 160 + idx * 5,
      vegType: "veg",
      jainFriendly: true,
      spiceLevel: 1,
      prepMinutes: 15,
      rating: 4.5,
      allergens: [],
    }));
    // Include non-Jain / non-veg dishes in R074 raw response to prove deterministic filtering keeps only jainFriendly && vegType==="veg"
    const rawItemsR074 = [
      ...jainDishesR074,
      { id: "DNJ1", name: "Veg NonJain Garlic Dal", price: 150, vegType: "veg", jainFriendly: false, spiceLevel: 1, prepMinutes: 15, rating: 4.2, allergens: [] },
      { id: "DNV1", name: "Egg Curry", price: 180, vegType: "egg", jainFriendly: true, spiceLevel: 2, prepMinutes: 20, rating: 4.1, allergens: [] },
    ];

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            groqCalls++;
            capturedBodies.push(body);
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "search_restaurants", arguments: '{"city":"Mumbai","available":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              // Model only asks for R068
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c2", function: { name: "get_menu", arguments: '{"restaurantId":"R068"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            // Round 3: Model summarizes verified R074 dishes injected by deterministic continuation
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content: "Desi Kitchen 74 (R074) has 15 light Jain lunch dishes including Jain Lunch Dish 1 (₹160).",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 4 restaurants",
          structuredContent: {
            total: 4,
            items: [
              { id: "R068", name: "Masala Cafe 68", city: "Mumbai", cuisine: "Biryani", rating: 4.6, budget: 2, isOpen: true },
              { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", cuisine: "South Indian", rating: 4.6, budget: 2, isOpen: true },
              { id: "R038", name: "Dosa Point 38", city: "Mumbai", cuisine: "Healthy", rating: 4.0, budget: 2, isOpen: true },
              { id: "R110", name: "Urban Darbar 110", city: "Mumbai", cuisine: "Healthy", rating: 3.8, budget: 2, isOpen: true },
            ],
          },
        };
      }
      if (name === "get_menu" && args.restaurantId === "R074") {
        return {
          ok: true,
          text: "Loaded 17",
          structuredContent: {
            restaurant: { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", isOpen: true },
            total: rawItemsR074.length,
            items: rawItemsR074,
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "Masala Cafe 68", city: "Mumbai", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: jainUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    // Executed search_restaurants -> get_menu(R068) -> auto get_menu(R074)
    expect(callMcp.mock.calls.map((c) => `${c[0]}:${(c[1] as any).restaurantId ?? ""}`)).toEqual([
      "search_restaurants:",
      "get_menu:R068",
      "get_menu:R074",
    ]);

    // Both get_menu calls preserved Jain & allergen constraints
    const r068Args = callMcp.mock.calls[1][1] as Record<string, unknown>;
    const r074Args = callMcp.mock.calls[2][1] as Record<string, unknown>;
    expect(r068Args.diet).toBe("jain");
    expect(r074Args.diet).toBe("jain");
    expect(r074Args.jainOnly).toBe(true);
    expect(r074Args.excludeAllergens).toEqual(["peanut"]);

    // Tool result for R074 filtered out non-Jain / non-veg dishes and preserved all 15 Jain dishes
    const r074ToolResult = events.find(
      (e): e is Extract<OrchestratorEvent, { type: "tool_result" }> =>
        e.type === "tool_result" && e.name === "get_menu" && (e.result as any)?.restaurant?.id === "R074"
    );
    expect(r074ToolResult).toBeDefined();
    expect((r074ToolResult!.result as any).total).toBe(15);
    expect((r074ToolResult!.result as any).items.every((d: any) => d.jainFriendly === true && d.vegType === "veg")).toBe(true);

    // No place_order or duplicate calls
    expect(callMcp.mock.calls.some((c) => c[0] === "place_order")).toBe(false);
    expect(collectTokens(events)).toContain("Desi Kitchen 74");
  });

  it("Intent #2 Mumbai Jain: continues to R038/R110 if R068 and R074 both return 0, and reports clearly if all return 0", async () => {
    let groqCalls = 0;
    const jainUser = {
      ...mockUser,
      id: "eval-jain-user-2",
      diet: "jain" as const,
      allergens: [],
      city: "Mumbai",
      budget: null,
      address: null,
    };

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "search_restaurants", arguments: '{"city":"Mumbai","available":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c2", function: { name: "get_menu", arguments: '{"restaurantId":"R068"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content: "Dosa Point 38 (R038) has verified Jain lunch dishes.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 4 restaurants",
          structuredContent: {
            total: 4,
            items: [
              { id: "R068", name: "Masala Cafe 68", city: "Mumbai", cuisine: "Biryani", rating: 4.6, budget: 2, isOpen: true },
              { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", cuisine: "South Indian", rating: 4.6, budget: 2, isOpen: true },
              { id: "R038", name: "Dosa Point 38", city: "Mumbai", cuisine: "Healthy", rating: 4.0, budget: 2, isOpen: true },
              { id: "R110", name: "Urban Darbar 110", city: "Mumbai", cuisine: "Healthy", rating: 3.8, budget: 2, isOpen: true },
            ],
          },
        };
      }
      if (name === "get_menu" && args.restaurantId === "R038") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R038", name: "Dosa Point 38", city: "Mumbai", isOpen: true },
            total: 1,
            items: [
              { id: "DJ038", name: "Jain Plain Dosa", price: 140, vegType: "veg", jainFriendly: true, spiceLevel: 1, prepMinutes: 12, rating: 4.4, allergens: [] },
            ],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "No Jain Rest", city: "Mumbai", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: jainUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    // Checked R068 -> R074 -> R038 without duplicates, stopped once R038 returned matching Jain dishes
    expect(callMcp.mock.calls.map((c) => `${c[0]}:${(c[1] as any).restaurantId ?? ""}`)).toEqual([
      "search_restaurants:",
      "get_menu:R068",
      "get_menu:R074",
      "get_menu:R038",
    ]);
    expect(collectTokens(events)).toContain("Dosa Point 38");
  });

  it("sanitizeMcpToolArgs strips generic meal/diet queries on get_menu while preserving specific dish-name queries", () => {
    for (const generic of [
      "light",
      "lunch",
      "dinner",
      "breakfast",
      "food",
      "meal",
      "Jain",
      "vegetarian",
      "veg",
      "spicy",
      "light jain lunch",
    ]) {
      const sanitized = sanitizeMcpToolArgs("get_menu", { restaurantId: "R074", query: generic });
      expect(sanitized.query).toBeUndefined();
    }

    for (const specific of ["Masala Dosa", "Idli Sambar", "Paneer Tikka"]) {
      const sanitized = sanitizeMcpToolArgs("get_menu", { restaurantId: "R074", query: specific });
      expect(sanitized.query).toBe(specific);
    }
  });

  it("Intent #2 Mumbai Jain: strips query='light' on R074 so its 15 Jain dishes return immediately", async () => {
    let groqCalls = 0;
    const jainUser = {
      ...mockUser,
      id: "eval-jain-light-strip",
      diet: "jain" as const,
      allergens: ["peanut"],
      city: "Mumbai",
      budget: null,
      address: null,
    };

    const jainDishesR074 = Array.from({ length: 15 }, (_, idx) => ({
      id: `DJ${String(idx + 1).padStart(3, "0")}`,
      name: `Rava Upma ${idx + 1}`,
      price: 160 + idx * 5,
      vegType: "veg",
      jainFriendly: true,
      spiceLevel: 1,
      prepMinutes: 15,
      rating: 4.5,
      allergens: [],
    }));

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "get_menu", arguments: '{"restaurantId":"R074","query":"light","jainOnly":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [{ delta: { content: "Found 15 Jain dishes at Desi Kitchen 74 (R074)." } }],
              },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      // Simulate literal dish-name matching: if query="light" were forwarded, 0 dishes would match
      const items = args.query
        ? jainDishesR074.filter((d) => d.name.toLowerCase().includes(String(args.query).toLowerCase()))
        : jainDishesR074;
      return {
        ok: true,
        text: `Loaded ${items.length}`,
        structuredContent: {
          restaurant: { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", isOpen: true },
          total: items.length,
          items,
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: jainUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    expect(callMcp).toHaveBeenCalledTimes(1);
    const args = callMcp.mock.calls[0][1] as Record<string, unknown>;
    expect(args.restaurantId).toBe("R074");
    expect(args.query).toBeUndefined();
    expect(args.diet).toBe("jain");
    expect(args.excludeAllergens).toEqual(["peanut"]);
    expect(collectTokens(events)).toContain("15 Jain dishes");
  });

  it("same-restaurant fallback: retries R074 without restrictive query when query-restricted get_menu returns 0, then returns all 15 Jain dishes", async () => {
    let groqCalls = 0;
    const jainUser = {
      ...mockUser,
      id: "eval-jain-same-rest-retry",
      diet: "jain" as const,
      allergens: ["peanut"],
      city: "Mumbai",
      budget: null,
      address: null,
    };

    const jainDishesR074 = Array.from({ length: 15 }, (_, idx) => ({
      id: `DJ${String(idx + 1).padStart(3, "0")}`,
      name: `Idli Sambar ${idx + 1}`,
      price: 150 + idx * 5,
      vegType: "veg",
      jainFriendly: true,
      spiceLevel: 1,
      prepMinutes: 15,
      rating: 4.5,
      allergens: [],
    }));

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "search_restaurants", arguments: '{"city":"Mumbai","available":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              // Model passes a specific/restrictive query that is not stripped by sanitizeMcpToolArgs
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c2", function: { name: "get_menu", arguments: '{"restaurantId":"R074","query":"jain thali","jainOnly":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [{ delta: { content: "Desi Kitchen 74 (R074) has 15 verified Jain dishes." } }],
              },
            ]);
          }),
        },
      },
    };

    const callMcp = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 2 restaurants",
          structuredContent: {
            total: 2,
            items: [
              { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", cuisine: "South Indian", rating: 4.6, budget: 2, isOpen: true },
              { id: "R068", name: "Masala Cafe 68", city: "Mumbai", cuisine: "Biryani", rating: 4.6, budget: 2, isOpen: true },
            ],
          },
        };
      }
      if (args.restaurantId === "R074" && !args.query) {
        return {
          ok: true,
          text: "Loaded 15",
          structuredContent: {
            restaurant: { id: "R074", name: "Desi Kitchen 74", city: "Mumbai", isOpen: true },
            total: 15,
            items: jainDishesR074,
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "Rest", city: "Mumbai", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: jainUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    // R074 was NOT marked fully checked prematurely: retried R074 without query before R068
    expect(callMcp.mock.calls.map((c) => `${c[0]}:${(c[1] as any).restaurantId ?? ""}:${(c[1] as any).query ?? ""}`)).toEqual([
      "search_restaurants::",
      "get_menu:R074:jain thali",
      "get_menu:R074:",
    ]);
    const retryArgs = callMcp.mock.calls[2][1] as Record<string, unknown>;
    expect(retryArgs.diet).toBe("jain");
    expect(retryArgs.jainOnly).toBe(true);
    expect(retryArgs.excludeAllergens).toEqual(["peanut"]);
    expect(callMcp.mock.calls.some((c) => c[0] === "place_order")).toBe(false);
    expect(collectTokens(events)).toContain("15 verified Jain dishes");
  });

  it("examines up to all 8 cached restaurants when earlier ones have 0 Jain dishes, reaching R038/R110 without duplicates", async () => {
    let groqCalls = 0;
    const jainUser = {
      ...mockUser,
      id: "eval-jain-all-8",
      diet: "jain" as const,
      allergens: [],
      city: "Mumbai",
      budget: null,
      address: null,
    };

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c1", function: { name: "search_restaurants", arguments: '{"city":"Mumbai","available":true}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqCalls === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, id: "c2", function: { name: "get_menu", arguments: '{"restaurantId":"R068"}' } },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [{ delta: { content: "Found Jain dishes at Urban Darbar 110 (R110)." } }],
              },
            ]);
          }),
        },
      },
    };

    const cached8 = ["R068", "R092", "R050", "R056", "R008", "R116", "R038", "R110"];
    const callMcp = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants") {
        return {
          ok: true,
          text: "Found 8 restaurants",
          structuredContent: {
            total: 8,
            items: cached8.map((id) => ({
              id,
              name: `Rest ${id}`,
              city: "Mumbai",
              cuisine: "Healthy",
              rating: 4.0,
              budget: 2,
              isOpen: true,
            })),
          },
        };
      }
      if (args.restaurantId === "R110") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R110", name: "Urban Darbar 110", city: "Mumbai", isOpen: true },
            total: 1,
            items: [
              { id: "DJ110", name: "Jain Khichdi", price: 180, vegType: "veg", jainFriendly: true, spiceLevel: 1, prepMinutes: 15, rating: 4.5, allergens: [] },
            ],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: `Rest ${args.restaurantId}`, city: "Mumbai", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "get me a light jain lunch" }],
      user: jainUser,
      memory: {},
      callMcpTool: callMcp,
      emit: (e) => events.push(e),
    });

    expect(callMcp.mock.calls.map((c) => `${c[0]}:${(c[1] as any).restaurantId ?? ""}`)).toEqual([
      "search_restaurants:",
      "get_menu:R068",
      "get_menu:R092",
      "get_menu:R050",
      "get_menu:R056",
      "get_menu:R008",
      "get_menu:R116",
      "get_menu:R038",
      "get_menu:R110",
    ]);
    expect(collectTokens(events)).toContain("Urban Darbar 110");
  });

  it("distinguishes Groq RPD, TPD, RPM, TPM and 413 payload-size errors from body and headers", () => {
    const rpdErr = new Groq.APIError(
      429,
      {
        error: {
          message:
            "Rate limit reached for model `openai/gpt-oss-120b` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s. Need more tokens? Upgrade to Dev Tier",
        },
      },
      undefined,
      new Headers({ "retry-after": "864", "x-ratelimit-remaining-requests": "0" })
    );
    expect(classifyGroqRateOrSizeError(rpdErr)).toBe("RATE_LIMIT_RPD");

    const rpdHeaderOnlyErr = new Groq.APIError(
      429,
      { error: { message: "Rate limit exceeded" } },
      undefined,
      new Headers({ "retry-after": "864", "x-ratelimit-remaining-requests": "0" })
    );
    expect(classifyGroqRateOrSizeError(rpdHeaderOnlyErr)).toBe("RATE_LIMIT_RPD");

    const tpdErr = new Groq.APIError(
      429,
      { error: { message: "Rate limit reached on tokens per day (TPD): Limit 200000, Used 200000" } },
      undefined,
      new Headers({ "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "15m" })
    );
    expect(classifyGroqRateOrSizeError(tpdErr)).toBe("RATE_LIMIT_TPD");

    const rpmErr = new Groq.APIError(
      429,
      {
        error: {
          message:
            "Rate limit reached on requests per minute (RPM): Limit 30, Used 30. Need more tokens? Upgrade to Dev Tier",
        },
      },
      undefined,
      new Headers({ "retry-after": "2", "x-ratelimit-remaining-requests": "0" })
    );
    expect(classifyGroqRateOrSizeError(rpmErr)).toBe("RATE_LIMIT_RPM");

    const tpmErr = new Groq.APIError(
      429,
      { error: { message: "Rate limit reached on tokens per minute (TPM): Limit 8000" } },
      undefined,
      new Headers({ "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "8s" })
    );
    expect(classifyGroqRateOrSizeError(tpmErr)).toBe("RATE_LIMIT_TPM");

    const payloadErr = new Groq.APIError(
      413,
      { error: { message: "Request too large for model" } },
      undefined,
      new Headers()
    );
    expect(classifyGroqRateOrSizeError(payloadErr)).toBe("PAYLOAD_TOO_LARGE");
  });

  it("does NOT trigger repeated retries when Groq RPD is exhausted", async () => {
    const createMock = vi.fn(async () => {
      throw new Groq.APIError(
        429,
        {
          error: {
            message:
              "Rate limit reached for model `openai/gpt-oss-120b` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s. Need more tokens? Upgrade to Dev Tier",
          },
        },
        undefined,
        new Headers({ "retry-after": "864", "x-ratelimit-remaining-requests": "0" })
      );
    });

    const mockClient: GroqClientLike = {
      chat: { completions: { create: createMock } },
    };

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "find veg food in Bengaluru" }],
      user: mockUser,
      memory: {},
      callMcpTool: vi.fn(),
      emit: (e) => events.push(e),
    });

    // Must fail immediately after 1 attempt — zero retries on RPD exhaustion
    expect(createMock).toHaveBeenCalledTimes(1);
    const errEvent = events.find((e) => e.type === "error") as { type: "error"; message: string } | undefined;
    expect(errEvent).toBeDefined();
    expect(errEvent!.message).toContain("RATE_LIMIT_RPD (429)");
    expect(errEvent!.message).toContain("retry-after=864");
    expect(errEvent!.message).not.toContain("waited");
  });

  it("parseDurationToMs supports h, d, m, s, and ms and classifies 1h reset header as RPD", () => {
    expect(parseDurationToMs("500ms")).toBe(500);
    expect(parseDurationToMs("30s")).toBe(30_000);
    expect(parseDurationToMs("2m")).toBe(120_000);
    expect(parseDurationToMs("1h")).toBe(3_600_000);
    expect(parseDurationToMs("2d")).toBe(172_800_000);
    expect(parseDurationToMs("1h30m")).toBe(5_400_000);
    expect(parseDurationToMs("invalid")).toBeNull();

    const rpdHourHeader = new Groq.APIError(
      429,
      { error: { message: "Rate limit exceeded" } },
      undefined,
      new Headers({ "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "1h" })
    );
    expect(classifyGroqRateOrSizeError(rpdHourHeader)).toBe("RATE_LIMIT_RPD");
  });

  it("propagates RATE_LIMIT_RPD and RATE_LIMIT_TPD during final schema-free summary instead of masking with fallback", async () => {
    for (const kind of ["RPD", "TPD"] as const) {
      let groqCalls = 0;
      const mockClient: GroqClientLike = {
        chat: {
          completions: {
            create: vi.fn(async () => {
              groqCalls++;
              if (groqCalls <= 4) {
                const restId = `R00${groqCalls}`;
                return makeChunkStream([
                  {
                    choices: [
                      {
                        delta: {
                          tool_calls: [
                            { index: 0, id: `c_${groqCalls}`, function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` } },
                          ],
                        },
                      },
                    ],
                  },
                ]);
              }
              throw new Groq.APIError(
                429,
                {
                  error: {
                    message:
                      kind === "RPD"
                        ? "Rate limit reached on requests per day (RPD): Limit 100, Used 100"
                        : "Rate limit reached on tokens per day (TPD): Limit 200000, Used 200000",
                  },
                },
                undefined,
                new Headers({ "retry-after": "864" })
              );
            }),
          },
        },
      };

      const callMcp = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
        ok: true,
        text: "Loaded 1",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "Rest", city: "Bengaluru", isOpen: true },
          total: 1,
          items: [{ id: "D0080", name: "Spicy Veg Biryani", price: 250, vegType: "veg", jainFriendly: false, spiceLevel: 4, prepMinutes: 15, rating: 4.5, allergens: [] }],
        },
      }));

      const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
      const events: OrchestratorEvent[] = [];

      await provider.runTurn({
        messages: [{ role: "user", content: "Find spicy veg food" }],
        user: mockUser,
        memory: {},
        callMcpTool: callMcp,
        emit: (e) => events.push(e),
      });

      expect(callMcp).toHaveBeenCalledTimes(4);
      const errEvent = events.find((e) => e.type === "error") as { type: "error"; message: string } | undefined;
      expect(errEvent).toBeDefined();
      expect(errEvent!.message).toContain(`RATE_LIMIT_${kind} (429)`);
      expect(collectTokens(events)).toBe("");
    }
  });

  it("Phase 4 personalization: seeds budget/UNKNOWN allergy status into Groq context and blocks relaxing saved veg diet", async () => {
    const capturedBodies: any[] = [];
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body) => {
            capturedBodies.push(body);
            return makeChunkStream([
              { choices: [{ delta: { content: "Showing vegetarian options within ₹500." } }] },
            ]);
          }),
        },
      },
    };

    const vegUserUnknownAllergy = {
      ...mockUser,
      diet: "veg" as const,
      allergens: [],
      allergiesUnknown: true,
      budget: 500,
      city: "Bengaluru",
    };

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "I want nonveg chicken biryani" }],
      user: vegUserUnknownAllergy,
      memory: {},
      callMcpTool: vi.fn(),
      emit: (e) => events.push(e),
    });

    const sysPrompt = capturedBodies[0].messages[0].content as string;
    expect(sysPrompt).toContain("allergens=UNKNOWN");
    expect(sysPrompt).toContain("budget=500");
    // Saved veg diet must NEVER be relaxed to nonveg by chat text
    expect(sysPrompt).toContain("diet=veg");
  });
});

describe("Allergy wording & prep-time vs delivery-time accuracy", () => {
  it("compactToolResultForModel separates dish-level allergens from UNKNOWN customer profile and flags unverified delivery ETA", () => {
    const compactedMenu = JSON.parse(
      compactToolResultForModel(
        "get_menu",
        true,
        {
          restaurant: { id: "R001", name: "Spice Villa", city: "Bengaluru", isOpen: true },
          appliedFilters: { allergiesUnknown: true },
          items: [
            {
              id: "D001",
              name: "Peanut Noodles",
              price: 220,
              vegType: "veg",
              jainFriendly: false,
              spiceLevel: 3,
              prepMinutes: 18,
              allergens: ["gluten", "peanut"],
            },
            {
              id: "D002",
              name: "Plain Rice",
              price: 120,
              vegType: "veg",
              jainFriendly: true,
              spiceLevel: 0,
              prepMinutes: 10,
              allergens: [],
            },
          ],
        },
        "Loaded menu"
      )
    ) as Record<string, any>;

    expect(compactedMenu.customerAllergyState).toBe("UNKNOWN");
    expect(compactedMenu.dishes[0].dishAllergensLabel).toBe("Contains: gluten, peanut");
    expect(compactedMenu.dishes[1].dishAllergensLabel).toBe(
      "Ingredient/allergen info incomplete in catalog (do not assume allergen-free)"
    );

    const compactedPreview = JSON.parse(
      compactToolResultForModel(
        "preview_order",
        true,
        {
          previewId: "prev_1",
          restaurant: { id: "R001", name: "Spice Villa", isOpen: true },
          items: [{ dishId: "D001", name: "Peanut Noodles", quantity: 1, lineTotal: 220 }],
          pricing: { subtotal: 220, tax: 11, deliveryFee: 30, total: 261 },
          delivery: { address: "12 MG Road, Bengaluru", etaMinutes: null, etaStatus: "UNVERIFIED" },
          requiresReconfirmation: false,
        },
        "Previewed order"
      )
    ) as Record<string, any>;

    expect(compactedPreview.deliveryEtaVerified).toBe(false);
    expect(String(compactedPreview.deliveryEtaNote).toLowerCase()).toContain(
      "delivery time cannot currently be verified"
    );
  });

  it("GroqAiProvider system prompt and final summary prompt enforce dish-level Contains wording and Prep time vs delivery ETA distinction", async () => {
    const capturedBodies: any[] = [];
    let callCount = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body: any) => {
            callCount++;
            capturedBodies.push(body);
            if (callCount <= 4) {
              const restId = `R00${callCount}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `c_${callCount}`,
                            function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Peanut Noodles — Prep time: 18 min · Contains: gluten, peanut (dish-level allergen info). Delivery time cannot currently be verified.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
      ok: true,
      text: "Loaded 1",
      structuredContent: {
        restaurant: { id: args.restaurantId, name: "Spice Villa", city: "Bengaluru", isOpen: true },
        total: 1,
        items: [
          {
            id: "D001",
            name: "Peanut Noodles",
            price: 220,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 3,
            prepMinutes: 18,
            rating: 4.4,
            allergens: ["gluten", "peanut"],
          },
        ],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find spicy veg food under 300 that arrives in 30 minutes" }],
      user: { ...mockUser, allergens: [], allergiesUnknown: true },
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const sysPrompt = String(capturedBodies[0].messages[0].content);
    expect(sysPrompt).toContain("Contains: <allergens>");
    expect(sysPrompt).toContain("do not describe every dish as potentially unsafe");
    expect(sysPrompt).toContain("Prep time");
    expect(sysPrompt).toContain("delivery time cannot currently be verified");

    const summarySysPrompt = String(capturedBodies[4].messages[0].content);
    expect(summarySysPrompt).toContain("Contains: ...");
    expect(summarySysPrompt).toContain("Prep time");
    expect(summarySysPrompt).toContain("delivery time cannot currently be verified");
  });

  it("GroqAiProvider deterministic fallback formats Contains: <allergens> and Prep time without calling dishes unsafe for UNKNOWN allergies", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls <= 4) {
              const restId = `R00${groqCalls}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `c_${groqCalls}`,
                            function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            throw new Error("Tool choice is none, but model called a tool.");
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
      ok: true,
      text: "Loaded 1",
      structuredContent: {
        restaurant: { id: args.restaurantId, name: "Spice Villa", city: "Bengaluru", isOpen: true },
        total: 1,
        items: [
          {
            id: "D001",
            name: "Peanut Noodles",
            price: 220,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 3,
            prepMinutes: 18,
            rating: 4.4,
            allergens: ["gluten", "peanut"],
          },
        ],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find spicy veg food under 300" }],
      user: { ...mockUser, allergens: [], allergiesUnknown: true },
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const output = collectTokens(events);
    expect(output).toContain("Contains: gluten, peanut");
    expect(output).toContain("Prep time: 18 min");
    expect(output.toLowerCase()).not.toContain("potentially unsafe");
  });
});

describe("Saved dietary preference vs temporary search diet", () => {
  const nonvegDelhiUser: UserProfile = {
    ...mockUser,
    city: "Delhi",
    diet: "nonveg",
    allergens: [],
    allergiesUnknown: true,
    budget: 500,
    address: "Laxmi Nagar near metro station",
  };

  it("distinguishes saved nonveg profile from temporary vegetarian search in system prompt and add_to_cart flow", async () => {
    const capturedBodies: any[] = [];
    let callCount = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body: any) => {
            callCount++;
            capturedBodies.push(body);
            if (callCount === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_add_veg",
                            function: {
                              name: "add_to_cart",
                              arguments: '{"dishId":"D0219","quantity":1}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Added Chole Bhature (Regular) to your cart. Your saved dietary preference remains nonveg.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Added 1x D0219 to cart.",
      structuredContent: {
        itemCount: 1,
        restaurant: { id: "R011", name: "Delhi Kitchen 11", isOpen: true },
        items: [
          {
            dishId: "D0219",
            name: "Chole Bhature (Regular)",
            quantity: 1,
            unitPrice: 180,
            lineTotal: 180,
            allergens: ["gluten"],
          },
        ],
        pricing: { subtotal: 180, taxRatePercent: 5, taxes: 9, deliveryCharges: 30, total: 219 },
        warnings: [],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Search vegetarian dishes and add D0219 to cart" }],
      user: nonvegDelhiUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const sysPrompt = String(capturedBodies[0].messages[0].content);
    expect(sysPrompt).toContain("User profile (saved preferences — authoritative");
    expect(sysPrompt).toContain("diet=nonveg");
    expect(sysPrompt).toContain("Active search constraints (temporary conversational filter ONLY");
    expect(sysPrompt).toContain("diet=veg");
    expect(nonvegDelhiUser.diet).toBe("nonveg");
  });

  it("final-summary path includes saved nonveg profile diet separately from active veg search filter", async () => {
    const capturedBodies: any[] = [];
    let callCount = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body: any) => {
            callCount++;
            capturedBodies.push(body);
            if (callCount <= 4) {
              const restId = `R01${callCount}`;
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `c_${callCount}`,
                            function: { name: "get_menu", arguments: `{"restaurantId":"${restId}"}` },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content: "Found vegetarian options. Your saved profile remains nonveg.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
      ok: true,
      text: "Loaded 1",
      structuredContent: {
        restaurant: { id: args.restaurantId, name: "Delhi Kitchen", city: "Delhi", isOpen: true },
        total: 1,
        items: [
          {
            id: "D0219",
            name: "Chole Bhature (Regular)",
            price: 180,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 2,
            prepMinutes: 15,
            rating: 4.5,
            allergens: ["gluten"],
          },
        ],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find vegetarian dishes in Delhi" }],
      user: nonvegDelhiUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const summarySysPrompt = String(capturedBodies[4].messages[0].content);
    expect(summarySysPrompt).toContain("Saved user profile (authoritative, unchanged by search filters): diet=nonveg");
    expect(summarySysPrompt).toContain("Active search constraints (temporary conversational filter only, not saved profile):");
    expect(summarySysPrompt).toContain("diet=veg");
    expect(summarySysPrompt).toContain("Never describe a temporary search diet filter as the user's saved dietary preference.");
  });

  it("retains temporary veg filter on follow-up within the same search, and clears it on a new unrelated search", async () => {
    const createMock = vi.fn(async () =>
      makeChunkStream([{ choices: [{ delta: { content: "Done." } }] }])
    );
    const mockClient: GroqClientLike = {
      chat: { completions: { create: createMock } },
    };
    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });

    // Follow-up within the same search retains temporary veg filter
    const followUpEvents: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian dishes in Delhi" },
        { role: "assistant", content: "Found Chole Bhature." },
        { role: "user", content: "Show me more options under 250" },
      ],
      user: nonvegDelhiUser,
      memory: { activeConstraints: { city: "Delhi", diet: "veg" } },
      callMcpTool: vi.fn(),
      emit: (e) => followUpEvents.push(e),
    });
    const followUpMemory = followUpEvents.find((e) => e.type === "memory") as
      | Extract<OrchestratorEvent, { type: "memory" }>
      | undefined;
    expect(followUpMemory?.memory.activeConstraints?.diet).toBe("veg");

    // New unrelated search clears stale temporary veg filter back to saved nonveg
    const newSearchEvents: OrchestratorEvent[] = [];
    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian dishes in Delhi" },
        { role: "assistant", content: "Found Chole Bhature." },
        { role: "user", content: "Start a new search for chicken biryani" },
      ],
      user: nonvegDelhiUser,
      memory: { activeConstraints: { city: "Delhi", diet: "veg" } },
      callMcpTool: vi.fn(),
      emit: (e) => newSearchEvents.push(e),
    });
    const newSearchMemory = newSearchEvents.find((e) => e.type === "memory") as
      | Extract<OrchestratorEvent, { type: "memory" }>
      | undefined;
    expect(newSearchMemory?.memory.activeConstraints?.diet).toBe("nonveg");
  });
});

describe("'Show me more' restaurant search & cache handling", () => {
  const nonvegDelhiUser: UserProfile = {
    ...mockUser,
    city: "Delhi",
    diet: "nonveg",
    allergens: [],
    allergiesUnknown: true,
    budget: 500,
    address: "Laxmi Nagar near metro station",
  };

  it("reuses cached restaurants, excludes already-checked ones, calls get_menu with active veg constraints, and keeps saved nonveg profile", async () => {
    const capturedBodies: any[] = [];
    let callCount = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body: any) => {
            callCount++;
            capturedBodies.push(body);
            if (callCount === 1) {
              // Model tries search_restaurants first, which must be blocked in favor of cached restaurants
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_blocked_search",
                            function: {
                              name: "search_restaurants",
                              arguments: '{"city":"Delhi","query":"vegetarian spicy under 300"}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (callCount === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_menu_r033",
                            function: { name: "get_menu", arguments: '{"restaurantId":"R033"}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content: "Here are more spicy vegetarian dishes under ₹300 from Delhi Spice 33.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
      ok: true,
      text: "Loaded 1",
      structuredContent: {
        restaurant: { id: "R033", name: "Delhi Spice 33", city: "Delhi", isOpen: true },
        total: 1,
        items: [
          {
            id: "D0501",
            name: "Chilli Paneer",
            price: 240,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 4,
            prepMinutes: 15,
            rating: 4.5,
            allergens: ["dairy"],
          },
        ],
      },
    }));

    const memory: ChatMemory = {
      activeConstraints: { city: "Delhi", diet: "veg", maxPrice: 300, minSpice: 3 },
      cachedRestaurants: [
        { id: "R009", name: "Dragon Express 9", city: "Delhi", cuisine: "Chinese", rating: 4.3, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
        { id: "R021", name: "Dosa Cafe 21", city: "Delhi", cuisine: "South Indian", rating: 4.4, priceBand: 2, isOpen: true, openHours: "08:00-22:00" },
        { id: "R033", name: "Delhi Spice 33", city: "Delhi", cuisine: "North Indian", rating: 4.5, priceBand: 2, isOpen: true, openHours: "11:00-23:00" },
      ],
      cachedMenus: {
        R009: {
          restaurant: { id: "R009", name: "Dragon Express 9", city: "Delhi", isOpen: true },
          dishes: [{ id: "D0100", name: "Veg Hakka Noodles", price: 220, vegType: "veg", jainFriendly: false, spiceLevel: 3, prepMinutes: 12, rating: 4.2, allergens: ["gluten"] }],
        },
        R021: {
          restaurant: { id: "R021", name: "Dosa Cafe 21", city: "Delhi", isOpen: true },
          dishes: [{ id: "D0200", name: "Masala Dosa", price: 180, vegType: "veg", jainFriendly: false, spiceLevel: 3, prepMinutes: 10, rating: 4.4, allergens: [] }],
        },
      },
    };

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian, spicy dishes in Delhi under ₹300." },
        { role: "assistant", content: "Found dishes at Dragon Express 9 and Dosa Cafe 21." },
        { role: "user", content: "Show me more vegetarian options." },
      ],
      user: nonvegDelhiUser,
      memory,
      callMcpTool,
      emit: (e) => events.push(e),
    });

    // search_restaurants was NOT executed; only get_menu for R033 ran
    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(callMcpTool).toHaveBeenCalledWith(
      "get_menu",
      expect.objectContaining({
        restaurantId: "R033",
        diet: "veg",
        maxPrice: 300,
        minSpice: 3,
      })
    );
    expect(nonvegDelhiUser.diet).toBe("nonveg");
    const sysPrompt = String(capturedBodies[0].messages[0].content);
    expect(sysPrompt).toContain("CONTINUATION REQUEST");
    expect(sysPrompt).toContain("R033");
    expect(sysPrompt).not.toContain("Unchecked cached open restaurants are already available (R009");
  });

  it("sanitizeMcpToolArgs strips generic diet/spice/price terms from search_restaurants.query while preserving names and cuisines", () => {
    const stripped1 = sanitizeMcpToolArgs("search_restaurants", {
      city: "Delhi",
      query: "vegetarian spicy under 300",
    });
    expect(stripped1.query).toBeUndefined();
    expect(stripped1.city).toBe("Delhi");

    const stripped2 = sanitizeMcpToolArgs("search_restaurants", {
      city: "Delhi",
      query: "veg spicy",
    });
    expect(stripped2.query).toBeUndefined();

    const preservedName = sanitizeMcpToolArgs("search_restaurants", {
      city: "Delhi",
      query: "Dragon Express 9",
    });
    expect(preservedName.query).toBe("Dragon Express 9");

    const preservedCuisine = sanitizeMcpToolArgs("search_restaurants", {
      city: "Delhi",
      query: "spicy South Indian",
    });
    expect(preservedCuisine.query).toBe("South Indian");
  });

  it("empty search_restaurants result does not overwrite existing valid cachedRestaurants", () => {
    const memory: ChatMemory = {
      cachedRestaurants: [
        { id: "R009", name: "Dragon Express 9", city: "Delhi", cuisine: "Chinese", rating: 4.3, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      ],
    };
    const emit = vi.fn();
    updateMemoryFromToolResult(memory, "search_restaurants", true, { total: 0, items: [] }, emit);
    expect(memory.cachedRestaurants).toHaveLength(1);
    expect(memory.cachedRestaurants?.[0]?.id).toBe("R009");
    expect(emit).not.toHaveBeenCalled();
  });

  it("fallback response retains Delhi and never asks for a city when remaining cached restaurants have no matches", async () => {
    let callCount = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            callCount++;
            if (callCount <= 4) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `c_${callCount}`,
                            function: { name: "get_menu", arguments: '{"restaurantId":"R033"}' },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            throw new Error("Tool choice is none, but model called a tool.");
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async () => ({
      ok: true,
      text: "Loaded 0",
      structuredContent: {
        restaurant: { id: "R033", name: "Delhi Spice 33", city: "Delhi", isOpen: true },
        total: 0,
        items: [],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian, spicy dishes in Delhi under ₹300." },
        { role: "assistant", content: "Found dishes at Dragon Express 9." },
        { role: "user", content: "Show me more vegetarian options." },
      ],
      user: nonvegDelhiUser,
      memory: {
        activeConstraints: { city: "Delhi", diet: "veg", maxPrice: 300, minSpice: 3 },
        cachedRestaurants: [
          { id: "R009", name: "Dragon Express 9", city: "Delhi", cuisine: "Chinese", rating: 4.3, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
          { id: "R033", name: "Delhi Spice 33", city: "Delhi", cuisine: "North Indian", rating: 4.5, priceBand: 2, isOpen: true, openHours: "11:00-23:00" },
        ],
        cachedMenus: {
          R009: {
            restaurant: { id: "R009", name: "Dragon Express 9", city: "Delhi", isOpen: true },
            dishes: [],
          },
        },
      },
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const output = collectTokens(events);
    expect(output).toContain("Delhi");
    expect(output.toLowerCase()).not.toContain("provide a city");
    expect(output.toLowerCase()).not.toContain("which city");
  });

  it("deterministically calls get_menu on remaining cached restaurants even when Groq returns toolCalls=[] asking for city", async () => {
    let callCount = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            callCount++;
            if (callCount === 1) {
              // Simulate the exact browser bug: Groq returns plain text asking for city with no tool calls
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        content:
                          "Sure! To find the best vegetarian options for you, could you let me know which city (or area) you're looking to order from?",
                      },
                    },
                  ],
                },
              ]);
            }
            // Final summary turn after deterministic get_menu
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Here are more spicy vegetarian options in Delhi under ₹300 from **Delhi Spice 33**: Chilli Paneer (`D0501`, ₹240).",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
      ok: true,
      text: "Loaded 1",
      structuredContent: {
        restaurant: { id: "R033", name: "Delhi Spice 33", city: "Delhi", isOpen: true },
        total: 1,
        items: [
          {
            id: "D0501",
            name: "Chilli Paneer",
            price: 240,
            vegType: "veg",
            jainFriendly: false,
            spiceLevel: 4,
            prepMinutes: 15,
            rating: 4.5,
            allergens: ["dairy"],
          },
        ],
      },
    }));

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian, spicy dishes in Delhi under ₹300." },
        { role: "assistant", content: "Found dishes at Dragon Express 9 and Dosa Cafe 21." },
        { role: "user", content: "Show me more vegetarian options." },
      ],
      user: nonvegDelhiUser,
      memory: {
        activeConstraints: { city: "Delhi", diet: "veg", maxPrice: 300, minSpice: 3 },
        cachedRestaurants: [
          { id: "R009", name: "Dragon Express 9", city: "Delhi", cuisine: "Chinese", rating: 4.3, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
          { id: "R021", name: "Dosa Cafe 21", city: "Delhi", cuisine: "South Indian", rating: 4.4, priceBand: 2, isOpen: true, openHours: "08:00-22:00" },
          { id: "R033", name: "Delhi Spice 33", city: "Delhi", cuisine: "North Indian", rating: 4.5, priceBand: 2, isOpen: true, openHours: "11:00-23:00" },
        ],
        cachedMenus: {
          R009: {
            restaurant: { id: "R009", name: "Dragon Express 9", city: "Delhi", isOpen: true },
            dishes: [],
          },
          R021: {
            restaurant: { id: "R021", name: "Dosa Cafe 21", city: "Delhi", isOpen: true },
            dishes: [],
          },
        },
      },
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(callMcpTool).toHaveBeenCalledWith(
      "get_menu",
      expect.objectContaining({
        restaurantId: "R033",
        diet: "veg",
        maxPrice: 300,
        minSpice: 3,
      })
    );

    const output = collectTokens(events);
    expect(output).toContain("Delhi Spice 33");
    expect(output).toContain("Chilli Paneer");
    expect(output.toLowerCase()).not.toContain("which city");
    expect(output.toLowerCase()).not.toContain("looking to order from");
  });

  it("replaces bogus city clarification with a Delhi-aware no-more-dishes message when cached restaurants are exhausted", async () => {
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () =>
            makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Sure! Could you let me know which city (or area) you're looking to order from?",
                    },
                  },
                ],
              },
            ])
          ),
        },
      },
    };

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [
        { role: "user", content: "Find vegetarian, spicy dishes in Delhi under ₹300." },
        { role: "assistant", content: "Found dishes at Dragon Express 9." },
        { role: "user", content: "Show me more vegetarian options." },
      ],
      user: nonvegDelhiUser,
      memory: {
        activeConstraints: { city: "Delhi", diet: "veg", maxPrice: 300, minSpice: 3 },
        cachedRestaurants: [
          { id: "R009", name: "Dragon Express 9", city: "Delhi", cuisine: "Chinese", rating: 4.3, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
        ],
        cachedMenus: {
          R009: {
            restaurant: { id: "R009", name: "Dragon Express 9", city: "Delhi", isOpen: true },
            dishes: [],
          },
        },
      },
      callMcpTool: vi.fn(),
      emit: (e) => events.push(e),
    });

    const output = collectTokens(events);
    expect(output).toContain("Delhi");
    expect(output.toLowerCase()).not.toContain("which city");
  });
});

describe("Chicken biryani search & unverified dish claim prevention", () => {
  const nonvegDelhiUser: UserProfile = {
    ...mockUser,
    city: "Delhi",
    diet: "nonveg",
    allergens: [],
    allergiesUnknown: true,
    budget: 500,
    address: "Laxmi Nagar near metro station",
  };

  it("triggers one controlled broader restaurant search when multi-word 'chicken biryani' query returns 0 restaurants, and warns against claiming R093 serves it", async () => {
    const capturedBodies: any[] = [];
    let groqRound = 0;

    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async (body: any) => {
            groqRound++;
            capturedBodies.push(body);
            if (groqRound === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_cb_search",
                            function: {
                              name: "search_restaurants",
                              arguments: '{"city":"Delhi","query":"chicken biryani","available":true}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            if (groqRound === 2) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_r093_menu",
                            function: {
                              name: "get_menu",
                              arguments: '{"restaurantId":"R093","query":"chicken biryani","diet":"nonveg","maxPrice":300}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Chicken biryani was not found at Biryani Express 93 (R093). Here are verified alternative Street Food dishes from R093.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants" && args.query === "chicken biryani") {
        return {
          ok: true,
          text: "Found 0",
          structuredContent: { total: 0, items: [] },
        };
      }
      if (name === "search_restaurants" && !args.query) {
        return {
          ok: true,
          text: "Found 1",
          structuredContent: {
            total: 1,
            items: [
              {
                id: "R093",
                name: "Biryani Express 93",
                city: "Delhi",
                cuisine: "Street Food",
                rating: 3.8,
                priceBand: 1,
                isOpen: true,
                openHours: "10:00-23:00",
              },
            ],
          },
        };
      }
      if (name === "get_menu" && args.restaurantId === "R093" && args.query === "chicken biryani") {
        return {
          ok: true,
          text: "Loaded 0",
          structuredContent: {
            restaurant: { id: "R093", name: "Biryani Express 93", city: "Delhi", isOpen: true },
            total: 0,
            items: [],
          },
        };
      }
      // Query-less fallback on R093 returns Street Food alternatives
      return {
        ok: true,
        text: "Loaded 1",
        structuredContent: {
          restaurant: { id: "R093", name: "Biryani Express 93", city: "Delhi", isOpen: true },
          total: 1,
          items: [
            {
              id: "D2301",
              name: "Aloo Tikki Chaat",
              price: 120,
              vegType: "veg",
              jainFriendly: false,
              spiceLevel: 2,
              prepMinutes: 10,
              rating: 4.1,
              allergens: ["gluten"],
            },
          ],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find chicken biryani in Delhi under ₹300" }],
      user: nonvegDelhiUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    // 1. Controlled broader restaurant search ran once without query
    expect(callMcpTool).toHaveBeenCalledWith(
      "search_restaurants",
      expect.objectContaining({ city: "Delhi", available: true })
    );
    const broaderCalls = callMcpTool.mock.calls.filter(
      (c) => c[0] === "search_restaurants" && !(c[1] as any).query
    );
    expect(broaderCalls).toHaveLength(1);

    // 2. System prompt explicitly warns that restaurant names/search_restaurants are not dish evidence
    const sysPrompt = String(capturedBodies[0].messages[0].content);
    expect(sysPrompt).toContain("search_restaurants searches ONLY restaurant ID, name, and cuisine");
    expect(sysPrompt).toContain("Never claim or imply a restaurant serves a requested dish unless get_menu returned that matching dish");

    // 3. Automatic menu check ran once on R093 (duplicate in round 2 was prevented) and reported 0 matches
    const r093MenuCalls = callMcpTool.mock.calls.filter(
      (c) => c[0] === "get_menu" && (c[1] as any).restaurantId === "R093" && (c[1] as any).query === "chicken biryani"
    );
    expect(r093MenuCalls).toHaveLength(1);
    const round3Messages = JSON.stringify(capturedBodies[2].messages);
    expect(round3Messages).toContain("0 matching dishes were found");
    expect(round3Messages).toContain("chicken biryani");

    // 4. Saved nonveg preference remains untouched
    expect(nonvegDelhiUser.diet).toBe("nonveg");
  });

  it("deterministic fallback labels alternative dishes explicitly when requested dish query was not found", async () => {
    let groqCalls = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqCalls++;
            if (groqCalls <= 4) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: `c_${groqCalls}`,
                            function: {
                              name: "get_menu",
                              arguments: '{"restaurantId":"R093","query":"chicken biryani"}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            throw new Error("Tool choice is none, but model called a tool.");
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      if (args.query === "chicken biryani") {
        return {
          ok: true,
          text: "Loaded 0",
          structuredContent: {
            restaurant: { id: "R093", name: "Biryani Express 93", city: "Delhi", isOpen: true },
            total: 0,
            items: [],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 1",
        structuredContent: {
          restaurant: { id: "R093", name: "Biryani Express 93", city: "Delhi", isOpen: true },
          total: 1,
          items: [
            {
              id: "D2301",
              name: "Aloo Tikki Chaat",
              price: 120,
              vegType: "veg",
              jainFriendly: false,
              spiceLevel: 2,
              prepMinutes: 10,
              rating: 4.1,
              allergens: ["gluten"],
            },
          ],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Check R093 for chicken biryani" }],
      user: nonvegDelhiUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    const output = collectTokens(events);
    expect(output).toContain("chicken biryani** was not found");
    expect(output.toLowerCase()).toContain("alternative");
    expect(output).toContain("Aloo Tikki Chaat");
  });

  it("still returns a genuinely matching chicken biryani dish when another restaurant actually serves it", async () => {
    let groqRound = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqRound++;
            if (groqRound === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_r093_0",
                            function: {
                              name: "get_menu",
                              arguments: '{"restaurantId":"R093","query":"chicken biryani"}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content: "Found **Chicken Biryani** (`D0999`, ₹260) at **Nizam Kitchen 50** (`R050`).",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const callMcpTool = vi.fn(async (_name: string, args: Record<string, unknown>) => {
      if (args.restaurantId === "R050" && args.query === "chicken biryani") {
        return {
          ok: true,
          text: "Loaded 1",
          structuredContent: {
            restaurant: { id: "R050", name: "Nizam Kitchen 50", city: "Delhi", isOpen: true },
            total: 1,
            items: [
              {
                id: "D0999",
                name: "Chicken Biryani",
                price: 260,
                vegType: "nonveg",
                jainFriendly: false,
                spiceLevel: 3,
                prepMinutes: 20,
                rating: 4.7,
                allergens: [],
              },
            ],
          },
        };
      }
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: "Biryani Express 93", city: "Delhi", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find chicken biryani under ₹300" }],
      user: nonvegDelhiUser,
      memory: {
        cachedRestaurants: [
          { id: "R093", name: "Biryani Express 93", city: "Delhi", cuisine: "Street Food", rating: 3.8, priceBand: 1, isOpen: true, openHours: "10:00-23:00" },
          { id: "R050", name: "Nizam Kitchen 50", city: "Delhi", cuisine: "North Indian", rating: 4.6, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
        ],
      },
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).toHaveBeenCalledWith(
      "get_menu",
      expect.objectContaining({
        restaurantId: "R050",
        query: "chicken biryani",
        diet: "nonveg",
        maxPrice: 300,
      })
    );
    const output = collectTokens(events);
    expect(output).toContain("Chicken Biryani");
    expect(output).toContain("Nizam Kitchen 50");
  });

  it("13-restaurant broader-search scenario: automatically checks actual menus with get_menu and blocks speculative claims like 'obvious choice' or 'likely to serve' for R093", async () => {
    let groqRound = 0;
    const mockClient: GroqClientLike = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            groqRound++;
            if (groqRound === 1) {
              return makeChunkStream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "tc_cb_delhi",
                            function: {
                              name: "search_restaurants",
                              arguments: '{"city":"Delhi","query":"chicken biryani","available":true}',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ]);
            }
            // Simulate Groq trying to emit speculative unverified claims on Round 2
            return makeChunkStream([
              {
                choices: [
                  {
                    delta: {
                      content:
                        "Biryani Express 93 is the most obvious choice, and other Delhi restaurants are likely to serve biryani.",
                    },
                  },
                ],
              },
            ]);
          }),
        },
      },
    };

    const broaderRestaurants = [
      { id: "R093", name: "Biryani Express 93", city: "Delhi", cuisine: "Street Food", rating: 3.8, priceBand: 1, isOpen: true, openHours: "10:00-23:00" },
      { id: "R011", name: "Delhi Kitchen 11", city: "Delhi", cuisine: "North Indian", rating: 4.2, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      { id: "R012", name: "Spice Route 12", city: "Delhi", cuisine: "Mughlai", rating: 4.1, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      { id: "R013", name: "Royal Tandoor 13", city: "Delhi", cuisine: "North Indian", rating: 4.0, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      { id: "R014", name: "Chaat Corner 14", city: "Delhi", cuisine: "Street Food", rating: 4.3, priceBand: 1, isOpen: true, openHours: "10:00-23:00" },
      { id: "R015", name: "Curry House 15", city: "Delhi", cuisine: "North Indian", rating: 4.1, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      { id: "R016", name: "Kebab Junction 16", city: "Delhi", cuisine: "North Indian", rating: 4.4, priceBand: 2, isOpen: true, openHours: "10:00-23:00" },
      { id: "R017", name: "Dosa Plaza 17", city: "Delhi", cuisine: "South Indian", rating: 4.2, priceBand: 1, isOpen: true, openHours: "10:00-23:00" },
    ];

    const callMcpTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === "search_restaurants" && args.query === "chicken biryani") {
        return {
          ok: true,
          text: "Found 0",
          structuredContent: { total: 0, items: [] },
        };
      }
      if (name === "search_restaurants" && !args.query) {
        return {
          ok: true,
          text: "Found 13",
          structuredContent: { total: 13, items: broaderRestaurants },
        };
      }
      // Every get_menu call with query="chicken biryani" returns 0 items
      return {
        ok: true,
        text: "Loaded 0",
        structuredContent: {
          restaurant: { id: args.restaurantId, name: String(args.restaurantId), city: "Delhi", isOpen: true },
          total: 0,
          items: [],
        },
      };
    });

    const provider = new GroqAiProvider({ apiKey: "gsk_test", client: mockClient });
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Find chicken biryani in Delhi under ₹300" }],
      user: nonvegDelhiUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    // Automatically checked actual menus of all 8 broader open restaurants with dish query & constraints
    const getMenuCalls = callMcpTool.mock.calls.filter((c) => c[0] === "get_menu");
    expect(getMenuCalls).toHaveLength(8);
    expect(getMenuCalls[0]?.[1]).toEqual(
      expect.objectContaining({
        restaurantId: "R093",
        query: "chicken biryani",
        diet: "nonveg",
        maxPrice: 300,
      })
    );

    // Speculative unverified claims were blocked and replaced with explicit verified no-match statement
    const output = collectTokens(events);
    expect(output.toLowerCase()).not.toContain("obvious choice");
    expect(output.toLowerCase()).not.toContain("likely to serve");
    expect(output).not.toContain("Biryani Express 93");
    expect(output.toLowerCase()).toContain("no matching **chicken biryani** dishes were found");
    expect(output).toContain("Delhi");
  });
});

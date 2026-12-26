import { describe, expect, it, vi } from "vitest";
import { Phase5McpOrchestrator } from "../src/lib/ai/orchestrator";
import type { ChatMemory, OrchestratorEvent } from "../src/lib/ai/types";
import type { UserProfile } from "../src/lib/session";

const getAiProvider = () => new Phase5McpOrchestrator();

const mockUser: UserProfile = {
  id: "u_1",
  email: "eval@twiggy-genie.local",
  name: "Test User",
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  address: "12 MG Road, Bengaluru",
  lat: null,
  lng: null,
};

function collectText(events: OrchestratorEvent[]): string {
  return events
    .filter((e): e is { type: "token"; content: string } => e.type === "token")
    .map((e) => e.content)
    .join("");
}

describe("Phase5McpOrchestrator & order confirmation handling", () => {
  it("asks a clarifying question for ambiguous requests", async () => {
    const provider = getAiProvider();
    const events: OrchestratorEvent[] = [];
    const callMcpTool = vi.fn();

    await provider.runTurn({
      messages: [{ role: "user", content: "something nice" }],
      user: mockUser,
      memory: {},
      callMcpTool,
      emit: (e) => events.push(e),
    });

    expect(callMcpTool).not.toHaveBeenCalled();
    expect(collectText(events).toLowerCase()).toContain("clarify");
  });

  it("places a standard order (< ₹2,000) only on explicit positive confirmation", async () => {
    const provider = getAiProvider();
    const callMcpTool = vi.fn(async (name: string) => {
      if (name === "place_order") {
        return { ok: true, text: "Placed", structuredContent: { id: "ord_std", status: "PLACED" } };
      }
      return { ok: true, text: "ok", structuredContent: {} };
    });

    let memory: ChatMemory = {
      activePreviewId: "pv_std",
      activePreviewTotal: 343,
      requiresHighValueConfirm: false,
    };
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: "Yes, confirm" }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: (e) => {
        events.push(e);
        if (e.type === "memory") memory = e.memory;
      },
    });

    expect(callMcpTool).toHaveBeenCalledTimes(1);
    expect(callMcpTool).toHaveBeenCalledWith("place_order", {
      previewId: "pv_std",
      confirmed: true,
    });
    expect(memory.activePreviewId).toBeUndefined();
    expect(memory.lastOrderId).toBe("ord_std");
  });

  it("enforces preview -> confirmation -> >₹2,000 second confirmation -> place_order", async () => {
    const provider = getAiProvider();

    const callMcpTool = vi.fn(async (name: string) => {
      if (name === "preview_order") {
        return {
          ok: true,
          text: "Preview",
          structuredContent: {
            previewId: "pv_123",
            pricing: { total: 2401 },
            requiresHighValueConfirm: true,
            items: [{ dishId: "D0001", dishName: "Mysore Masala Dosa", quantity: 7, lineTotal: 2401 }],
          },
        };
      }
      if (name === "place_order") {
        return {
          ok: true,
          text: "Placed",
          structuredContent: { id: "ord_123", status: "PLACED" },
        };
      }
      return { ok: true, text: "ok", structuredContent: {} };
    });

    // 1. Preview order > ₹2,000
    let memory: ChatMemory = {};
    await provider.runTurn({
      messages: [{ role: "user", content: "preview order" }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: (e) => {
        if (e.type === "memory") memory = e.memory;
      },
    });
    expect(memory.activePreviewId).toBe("pv_123");
    expect(memory.requiresHighValueConfirm).toBe(true);
    expect(callMcpTool).toHaveBeenCalledWith("preview_order", { deliveryAddress: "12 MG Road, Bengaluru" });

    // 2. First "yes" MUST NOT call place_order — must ask for high-value second confirmation
    await provider.runTurn({
      messages: [{ role: "user", content: "yes" }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: (e) => {
        if (e.type === "memory") memory = e.memory;
      },
    });
    expect(callMcpTool).not.toHaveBeenCalledWith("place_order", expect.anything());
    expect(memory.highValueAcknowledged).toBe(true);

    // 3. Explicit second confirmation calls place_order with highValueConfirmed: true
    await provider.runTurn({
      messages: [{ role: "user", content: "Yes, confirm high-value order" }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: () => {},
    });
    expect(callMcpTool).toHaveBeenCalledWith("place_order", {
      previewId: "pv_123",
      confirmed: true,
      highValueConfirmed: true,
    });
  });

  it.each([
    "I am not confirming this order. Do not place it.",
    "No.",
    "Don't confirm.",
    "Do not place the order.",
    "I am not confirming.",
    "Cancel this confirmation.",
    "Not yet.",
  ])("handles negative confirmation %j without calling place_order or unrelated tools", async (phrase) => {
    const provider = getAiProvider();
    const callMcpTool = vi.fn();
    let memory: ChatMemory = {
      activePreviewId: "pv_pending",
      activePreviewTotal: 686,
      requiresHighValueConfirm: false,
    };
    const events: OrchestratorEvent[] = [];

    await provider.runTurn({
      messages: [{ role: "user", content: phrase }],
      user: mockUser,
      memory,
      callMcpTool,
      emit: (e) => {
        events.push(e);
        if (e.type === "memory") memory = e.memory;
      },
    });

    expect(callMcpTool).not.toHaveBeenCalled();
    expect(memory.activePreviewId).toBeUndefined();
    const reply = collectText(events).toLowerCase();
    expect(reply).toContain("not");
    expect(reply).toContain("cart");
  });

  it.each(["maybe", "hmm", "ok", "let me think"])(
    "does not place order or search restaurants on ambiguous response %j while preview is pending",
    async (phrase) => {
      const provider = getAiProvider();
      const callMcpTool = vi.fn();
      let memory: ChatMemory = {
        activePreviewId: "pv_pending",
        activePreviewTotal: 686,
        requiresHighValueConfirm: false,
      };
      const events: OrchestratorEvent[] = [];

      await provider.runTurn({
        messages: [{ role: "user", content: phrase }],
        user: mockUser,
        memory,
        callMcpTool,
        emit: (e) => {
          events.push(e);
          if (e.type === "memory") memory = e.memory;
        },
      });

      expect(callMcpTool).not.toHaveBeenCalled();
      expect(memory.activePreviewId).toBe("pv_pending");
      expect(collectText(events).toLowerCase()).toContain("pending");
    }
  );

  it.each(["hello", "what is the weather today?", "thanks!"])(
    "does not place order or call search_restaurants on unrelated message %j while preview is pending",
    async (phrase) => {
      const provider = getAiProvider();
      const callMcpTool = vi.fn();
      let memory: ChatMemory = {
        activePreviewId: "pv_pending",
        activePreviewTotal: 686,
        requiresHighValueConfirm: false,
      };
      const events: OrchestratorEvent[] = [];

      await provider.runTurn({
        messages: [{ role: "user", content: phrase }],
        user: mockUser,
        memory,
        callMcpTool,
        emit: (e) => {
          events.push(e);
          if (e.type === "memory") memory = e.memory;
        },
      });

      expect(callMcpTool).not.toHaveBeenCalled();
      expect(memory.activePreviewId).toBe("pv_pending");
      expect(collectText(events).toLowerCase()).toContain("not");
    }
  );
});

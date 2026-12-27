import { randomUUID } from "node:crypto";
import { HIGH_VALUE_ORDER_THRESHOLD_INR } from "@twiggy/shared";
import {
  isExplicitHighValueSecondConfirm,
  isExplicitPositiveConfirmation,
  isNegativeConfirmation,
  summarizeToolResult,
} from "./safety-guards";
import type { AiProvider, AiTurnInput, ChatMemory, OrchestratorEvent } from "./types";

const KNOWN_CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const KNOWN_CUISINES = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Healthy",
  "Desserts",
  "Seafood",
  "Street Food",
] as const;

async function streamText(emit: (e: OrchestratorEvent) => void, text: string): Promise<void> {
  const words = text.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 3) {
    emit({ type: "token", content: words.slice(i, i + 3).join("") });
    await new Promise((r) => setTimeout(r, 8));
  }
}

function detectCity(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes("bangalore")) return "Bengaluru";
  return KNOWN_CITIES.find((c) => lower.includes(c.toLowerCase()));
}

function detectCuisine(text: string): string | undefined {
  const lower = text.toLowerCase();
  return KNOWN_CUISINES.find((c) => lower.includes(c.toLowerCase()));
}

function detectDiet(text: string): "veg" | "jain" | "eggetarian" | "nonveg" | undefined {
  const lower = text.toLowerCase();
  if (/\bjain\b/.test(lower)) return "jain";
  if (/\bnon[-\s]?veg\b/.test(lower)) return "nonveg";
  if (/\beggetarian\b/.test(lower)) return "eggetarian";
  if (/\b(veg|vegetarian)\b/.test(lower)) return "veg";
  return undefined;
}

function detectAllergens(text: string): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase();
  const candidates = ["peanut", "dairy", "gluten", "soy", "egg", "shellfish", "tree_nut", "fish"];
  for (const a of candidates) {
    if (lower.includes(a.replace("_", " ")) || lower.includes(a)) {
      found.push(a);
    }
  }
  if (/\b(nuts?|cashew|almond)\b/.test(lower) && !found.includes("tree_nut")) {
    found.push("tree_nut");
  }
  return found;
}

function detectMaxPrice(text: string): number | undefined {
  const match = /(?:under|below|max|within|budget)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

function isExplicitCommerceIntent(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(view|show|check|what'?s in)\s+(my\s+)?cart\b/.test(lower) ||
    /\b(preview|checkout|check out)\b/.test(lower) ||
    /\b(track|status|where is my order)\b/.test(lower) ||
    /\b(D\d{4,}|R\d{3,})\b/i.test(text) ||
    Boolean(detectCity(text) || detectCuisine(text))
  );
}

/**
 * Phase 5 MCP-backed conversational orchestrator.
 * Strictly routes every action through the 8 official MCP tools on /mcp,
 * keeps confirmation and >₹2,000 reconfirmation mandatory, and is cleanly
 * replaceable by GroqAiProvider in Phase 6.
 */
export class Phase5McpOrchestrator implements AiProvider {
  public readonly id = "phase5-mcp-orchestrator";

  async runTurn(input: AiTurnInput): Promise<void> {
    const lastMsg = input.messages[input.messages.length - 1]?.content.trim() ?? "";
    const lower = lastMsg.toLowerCase();
    const memory: ChatMemory = { ...input.memory };

    const invoke = async (name: string, args: Record<string, unknown>) => {
      const id = `tc_${randomUUID().slice(0, 8)}`;
      input.emit({ type: "tool_call", id, name, args });
      const res = await input.callMcpTool(name, args);
      const summary = summarizeToolResult(name, res.ok, res.structuredContent);
      input.emit({
        type: "tool_result",
        id,
        name,
        ok: res.ok,
        summary,
        result: res.structuredContent ?? res.text,
      });
      if (res.ok && (name === "add_to_cart" || name === "place_order")) {
        input.emit({ type: "cart_updated" });
      }
      if (res.ok && (name === "place_order" || name === "cancel_order")) {
        input.emit({
          type: "order_updated",
          orderId: typeof res.structuredContent?.id === "string" ? res.structuredContent.id : undefined,
        });
      }
      return res;
    };

    // 1. Active order preview confirmation / refusal / clarification gate (never auto-places!)
    if (memory.activePreviewId) {
      // 1a. Negative confirmation / refusal -> keep order unplaced, call ZERO tools
      if (isNegativeConfirmation(lastMsg)) {
        memory.activePreviewId = undefined;
        memory.activePreviewTotal = undefined;
        memory.requiresHighValueConfirm = undefined;
        memory.highValueAcknowledged = undefined;
        input.emit({ type: "memory", memory });

        await streamText(
          input.emit,
          "Understood — I have **not** placed the order and cancelled this confirmation. Your cart items are still saved. You can update your cart or say **\"preview order\"** whenever you're ready to review again."
        );
        return;
      }

      // 1b. Unambiguous explicit positive confirmation -> place_order (with >₹2,000 guard)
      if (isExplicitPositiveConfirmation(lastMsg)) {
        if (memory.requiresHighValueConfirm && !memory.highValueAcknowledged) {
          if (!isExplicitHighValueSecondConfirm(lower)) {
            memory.highValueAcknowledged = true;
            input.emit({ type: "memory", memory });
            await streamText(
              input.emit,
              `This order total is **₹${memory.activePreviewTotal}**, which exceeds **₹${HIGH_VALUE_ORDER_THRESHOLD_INR}**.\n\nPlease reply **"Yes, confirm high-value order"** (or click **Confirm High-Value Order** on the preview card) to place it.`
            );
            return;
          }
        }

        const res = await invoke("place_order", {
          previewId: memory.activePreviewId,
          confirmed: true,
          ...(memory.requiresHighValueConfirm ? { highValueConfirmed: true } : {}),
        });

        if (!res.ok) {
          await streamText(
            input.emit,
            `I couldn't place the order: **${String(res.structuredContent?.message ?? res.text)}**`
          );
          return;
        }

        const orderId = String(res.structuredContent?.id ?? "");
        memory.activePreviewId = undefined;
        memory.activePreviewTotal = undefined;
        memory.requiresHighValueConfirm = undefined;
        memory.highValueAcknowledged = undefined;
        memory.lastOrderId = orderId;
        input.emit({ type: "memory", memory });

        await streamText(
          input.emit,
          `Order **${orderId}** has been placed! Status: **${String(res.structuredContent?.status ?? "PLACED")}**. You can ask me to track or cancel it anytime.`
        );
        return;
      }

      // 1c. Ambiguous or unrelated message while preview is pending -> do NOT place or search_restaurants
      if (!isExplicitCommerceIntent(lastMsg)) {
        await streamText(
          input.emit,
          `Your order preview (**${memory.activePreviewId}**, ₹${memory.activePreviewTotal ?? 0}) is still pending and has **not** been placed.\n\nReply **"Yes, confirm"** to place it, **"No, don't place it"** to cancel this confirmation, or tell me how you'd like to update your cart.`
        );
        return;
      }
    }

    // 2. Track order
    const trackMatch = /\btrack\b.*?(ord_[a-zA-Z0-9-]+)?/i.exec(lastMsg);
    if (trackMatch && /\b(track|status|where is my order)\b/i.test(lower)) {
      const orderId = trackMatch[1] ?? memory.lastOrderId;
      if (!orderId) {
        await streamText(
          input.emit,
          "Which order ID would you like me to track? (For example, `ord_...`, or place an order first.)"
        );
        return;
      }
      const res = await invoke("track_order", { orderId });
      if (!res.ok) {
        await streamText(input.emit, `Could not track order: ${String(res.structuredContent?.message ?? res.text)}`);
        return;
      }
      await streamText(
        input.emit,
        `Order **${orderId}** is currently **${String(res.structuredContent?.status)}** (Total: ₹${String((res.structuredContent?.pricing as any)?.total ?? 0)}).`
      );
      return;
    }

    // 3. Cancel order
    const cancelMatch = /\bcancel\b.*?(ord_[a-zA-Z0-9-]+)?/i.exec(lastMsg);
    if (cancelMatch && /\bcancel\b/i.test(lower) && !/\bcart\b/i.test(lower)) {
      const orderId = cancelMatch[1] ?? memory.lastOrderId;
      if (!orderId) {
        await streamText(input.emit, "Please share the order ID you'd like to cancel (e.g., `ord_...`).");
        return;
      }
      const res = await invoke("cancel_order", { orderId, reason: "Requested via Twiggy Genie chat" });
      if (!res.ok) {
        await streamText(input.emit, `Unable to cancel order: ${String(res.structuredContent?.message ?? res.text)}`);
        return;
      }
      await streamText(input.emit, `Order **${orderId}** has been **CANCELLED**.`);
      return;
    }

    // 4. View cart
    if (/\b(view|show|check|what'?s in)\s+(my\s+)?cart\b/i.test(lower)) {
      const res = await invoke("view_cart", {});
      if (!res.ok) {
        await streamText(input.emit, `Could not load your cart: ${String(res.structuredContent?.message ?? res.text)}`);
        return;
      }
      const count = Number(res.structuredContent?.itemCount ?? 0);
      if (count === 0) {
        await streamText(input.emit, "Your cart is currently empty. Tell me what city or cuisine you're craving!");
        return;
      }
      const total = (res.structuredContent?.pricing as any)?.total ?? 0;
      const restName = (res.structuredContent?.restaurant as any)?.name ?? "Restaurant";
      await streamText(
        input.emit,
        `Your cart from **${restName}** has **${count} item(s)** totaling **₹${total}**. Say **"preview order"** (with your delivery address) when you're ready to review before confirming.`
      );
      return;
    }

    // 5. Preview / Checkout
    if (/\b(preview|checkout|check out|place\s+(my\s+)?order|order\s+now)\b/i.test(lower)) {
      const addrMatch = /(?:to|at|address[:\s]+)\s*([A-Za-z0-9 ,.-]{6,150})/i.exec(lastMsg);
      const deliveryAddress = addrMatch?.[1]?.trim() ?? memory.deliveryAddress ?? input.user.address;
      if (!deliveryAddress) {
        await streamText(
          input.emit,
          "Before I generate your order preview, please share your **delivery address** (e.g., `Preview order to 12 MG Road, Bengaluru`)."
        );
        return;
      }

      memory.deliveryAddress = deliveryAddress;
      const res = await invoke("preview_order", { deliveryAddress });
      if (!res.ok) {
        await streamText(input.emit, `Preview failed: ${String(res.structuredContent?.message ?? res.text)}`);
        return;
      }

      const data = res.structuredContent ?? {};
      const total = Number((data.pricing as any)?.total ?? 0);
      memory.activePreviewId = String(data.previewId);
      memory.activePreviewTotal = total;
      memory.requiresHighValueConfirm = Boolean(data.requiresHighValueConfirm);
      memory.highValueAcknowledged = false;
      input.emit({ type: "memory", memory });

      const itemsList = Array.isArray(data.items)
        ? (data.items as Array<any>).map((i) => `- ${i.quantity}x ${i.dishName} (₹${i.lineTotal})`).join("\n")
        : "";

      const confirmNote = data.requiresHighValueConfirm
        ? `\n\n⚠️ **High-value order (> ₹${HIGH_VALUE_ORDER_THRESHOLD_INR}):** Explicit second confirmation is required before placing.`
        : `\n\nReply **"Yes, confirm"** (or click Confirm in the cart/preview panel) to place this order.`;

      await streamText(
        input.emit,
        `**Order Preview Ready** (${String(data.previewId)})\n\n${itemsList}\n\n- **Total:** ₹${total}\n- **Delivery Address:** ${deliveryAddress}${confirmNote}`
      );
      return;
    }

    // 6. Add dish by explicit ID (e.g. D0001) or "add <dish>"
    const dishIdMatch = /\b(D\d{4,})\b/i.exec(lastMsg);
    const qtyMatch = /\b(\d{1,2})\s*(?:x|of|plates?|nos?)?\b/i.exec(lastMsg);
    const quantity = qtyMatch ? Math.min(50, Math.max(1, Number(qtyMatch[1]))) : 1;

    if (dishIdMatch) {
      const dishId = dishIdMatch[1].toUpperCase();
      const res = await invoke("add_to_cart", { dishId, quantity });
      if (!res.ok) {
        await streamText(
          input.emit,
          `I couldn't add **${dishId}**: ${String(res.structuredContent?.message ?? res.text)}`
        );
        return;
      }
      memory.activePreviewId = undefined;
      input.emit({ type: "memory", memory });
      const total = (res.structuredContent?.pricing as any)?.total ?? 0;
      await streamText(
        input.emit,
        `Added **${quantity}x ${dishId}** to your cart. Current total: **₹${total}**. Would you like to add anything else or **preview your order**?`
      );
      return;
    }

    // Handle ambiguous follow-ups like "make it two" without dish context
    if (/^(make it two|something nice|anything|surprise me|order food)$/i.test(lastMsg)) {
      const cityHint = memory.lastCity ?? input.user.city;
      await streamText(
        input.emit,
        cityHint
          ? `Could you clarify what you're in the mood for in **${cityHint}** — for example a cuisine (South Indian, North Indian, Biryani, Chinese, Desserts), spice level, or budget?`
          : "I'd love to help! Which **city** (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) and **cuisine or dish** are you looking for?"
      );
      return;
    }

    // 7. Get menu for explicit restaurant ID (e.g. R001)
    const restIdMatch = /\b(R\d{3,})\b/i.exec(lastMsg);
    if (restIdMatch) {
      const restaurantId = restIdMatch[1].toUpperCase();
      const diet = detectDiet(lastMsg);
      const excludeAllergens = detectAllergens(lastMsg);
      const maxPrice = detectMaxPrice(lastMsg);

      const res = await invoke("get_menu", {
        restaurantId,
        ...(diet ? { diet } : {}),
        ...(excludeAllergens.length > 0 ? { excludeAllergens } : {}),
        ...(maxPrice ? { maxPrice } : {}),
      });

      if (!res.ok) {
        await streamText(input.emit, `Could not load menu for ${restaurantId}: ${String(res.structuredContent?.message ?? res.text)}`);
        return;
      }

      const data = res.structuredContent ?? {};
      const rest = data.restaurant as Record<string, any> | undefined;
      const items = Array.isArray(data.items) ? (data.items as Array<any>) : [];
      memory.lastRestaurantId = restaurantId;
      memory.lastRestaurantName = rest?.name;
      memory.lastDishes = items.slice(0, 8).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        restaurantId,
      }));
      input.emit({ type: "memory", memory });

      if (items.length === 0) {
        await streamText(
          input.emit,
          `No dishes at **${String(rest?.name ?? restaurantId)}** matched all of your dietary/allergen/price filters. Try relaxing the price cap or choosing another restaurant.`
        );
        return;
      }

      const lines = items.slice(0, 6).map(
        (d) =>
          `- **${d.name}** (\`${d.id}\`) — ₹${d.price} · ${d.vegType}${d.jainFriendly ? " · Jain" : ""} · Spice ${d.spiceLevel}/5 · Prep time: ${d.prepMinutes} min · ${d.allergens?.length ? `Contains: ${d.allergens.join(", ")} (dish-level allergen info)` : "Allergen info incomplete in catalog (do not assume allergen-free)"}`
      );
      const closedNote = rest?.isOpen === false ? "\n\n⚠️ *Note: This restaurant is currently closed and cannot accept orders.*" : "";
      await streamText(
        input.emit,
        `Here are top matching dishes at **${String(rest?.name ?? restaurantId)}** (${String(rest?.city ?? "")}):\n\n${lines.join("\n")}${closedNote}\n\nTell me a dish ID (like \`${items[0].id}\`) and quantity to add it to your cart!`
      );
      return;
    }

    // 8. Default: search restaurants using extracted city, cuisine, diet/budget hints
    const city = detectCity(lastMsg) ?? memory.lastCity ?? input.user.city ?? undefined;
    const cuisine = detectCuisine(lastMsg) ?? memory.lastCuisine;
    if (city) memory.lastCity = city;
    if (cuisine) memory.lastCuisine = cuisine;
    input.emit({ type: "memory", memory });

    const searchArgs: Record<string, unknown> = {
      ...(city ? { city } : {}),
      ...(cuisine ? { cuisine } : {}),
      available: true,
      limit: 6,
    };
    if (!city && !cuisine) {
      searchArgs.query = lastMsg.slice(0, 60);
    }

    const res = await invoke("search_restaurants", searchArgs);
    if (!res.ok) {
      await streamText(input.emit, `Search failed: ${String(res.structuredContent?.message ?? res.text)}`);
      return;
    }

    const items = Array.isArray(res.structuredContent?.items)
      ? (res.structuredContent.items as Array<Record<string, any>>)
      : [];

    if (items.length === 0) {
      await streamText(
        input.emit,
        `I couldn't find open restaurants matching "${lastMsg}". Try specifying a city (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) or cuisine.`
      );
      return;
    }

    const list = items
      .slice(0, 5)
      .map(
        (r) =>
          `- **${r.name}** (\`${r.id}\`) — ${r.cuisine} · ${r.city} · ⭐ ${r.rating} · Band ${r.priceBand}/4 · ${r.openHours}`
      )
      .join("\n");

    await streamText(
      input.emit,
      `Here are open restaurants${city ? ` in **${city}**` : ""}:\n\n${list}\n\nSay **"Show menu for ${items[0].id}"** (with any dietary/spice/price preferences) to browse dishes.`
    );
  }
}

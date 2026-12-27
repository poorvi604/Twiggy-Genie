import type { UserProfile } from "../session";
import type {
  ActiveSearchConstraints,
  CachedDishSummary,
  CachedMenuEntry,
  CachedRestaurantSummary,
  ChatMemory,
  ConversationTurn,
  OrchestratorEvent,
} from "./types";

export const ALLOWED_MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

export type AllowedMcpToolName = (typeof ALLOWED_MCP_TOOL_NAMES)[number];

export function isAllowedMcpTool(name: string): name is AllowedMcpToolName {
  return (ALLOWED_MCP_TOOL_NAMES as readonly string[]).includes(name);
}

export function hasNegationCue(text: string): boolean {
  return /\b(no|not|don'?t|do\s+not|never|cancel|stop|abort|dismiss|nope|nah)\b/i.test(text);
}

export function isNegativeConfirmation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    /^(no|nope|nah|not yet|wait|hold on|never mind|stop|dismiss)[.!\s]*$/i.test(trimmed) ||
    /\b(don'?t|do\s+not)\s+(confirm|place|order|proceed)\b/i.test(trimmed) ||
    /\b(i\s+am\s+|i'?m\s+)?not\s+confirming\b/i.test(trimmed) ||
    /\bnot\s+placing\b/i.test(trimmed) ||
    /\bcancel\s+(this\s+)?(confirmation|order\s+preview|preview)\b/i.test(trimmed) ||
    /\bnot\s+yet\b/i.test(trimmed)
  );
}

export function isExplicitPositiveConfirmation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || hasNegationCue(trimmed)) return false;
  return /^(?:yes(?:\s*,?\s*(?:please|confirm(?:\s+(?:my|this|the)\s+order|\s+it|\s+and\s+place(?:\s+(?:my|this|the)\s+order|\s+it)?|\s+(?:the\s+)?high[-\s]?value\s+order)?|place(?:\s+(?:my|this|the)\s+order|\s+it)?|go\s+ahead|proceed))?|(?:ok|okay|sure)\s*,?\s*(?:confirm(?:\s+(?:my|this|the)\s+order|\s+it|\s+and\s+place(?:\s+(?:my|this|the)\s+order|\s+it)?)?|place(?:\s+(?:my|this|the)\s+order|\s+it)|go\s+ahead|proceed)|confirm(?:\s+(?:and\s+place\s+)?(?:(?:my|this|the)\s+order|it|(?:the\s+)?high[-\s]?value\s+order))?|place\s+(?:it|(?:my|this|the)\s+order|order)|proceed|go\s+ahead|i\s+confirm(?:\s+(?:my|this|the)\s+order)?)[.!\s]*$/i.test(
    trimmed
  );
}

export function isExplicitHighValueSecondConfirm(text: string): boolean {
  if (hasNegationCue(text)) return false;
  return /second|high.?value|over\s*2,?000|above\s*2,?000/i.test(text);
}

export function isAmbiguousPendingReply(text: string): boolean {
  const trimmed = text.trim();
  return /^(maybe|hmm+|hm+|ok|okay|let me think|not sure|idk|probably|perhaps)[.!\s]*$/i.test(trimmed);
}

const GENERIC_MEAL_QUERY_WORDS = new Set([
  "light",
  "lunch",
  "dinner",
  "breakfast",
  "brunch",
  "snack",
  "snacks",
  "food",
  "foods",
  "meal",
  "meals",
  "dish",
  "dishes",
  "item",
  "items",
  "jain",
  "vegetarian",
  "veg",
  "nonveg",
  "non-veg",
  "eggetarian",
  "egg",
  "spicy",
  "mild",
  "healthy",
  "tasty",
  "good",
  "best",
  "something",
  "anything",
  "special",
  "options",
  "menu",
]);

/**
 * Returns true when a get_menu `query` consists solely of generic meal,
 * dietary, or adjective descriptors rather than a specific dish name.
 */
export function isGenericMealQuery(query: string): boolean {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length > 0 && tokens.every((t) => GENERIC_MEAL_QUERY_WORDS.has(t));
}

/**
 * Sanitizes LLM-generated MCP tool arguments without weakening Zod schemas:
 * strips null/undefined/empty strings and invalid 0/negative numeric bounds
 * (e.g., minPrice: 0, maxPrice: 0, cuisine: "", budget: null).
 */
export function sanitizeMcpToolArgs(
  toolName: string,
  rawArgs: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawArgs)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (!trimmed) continue;
      cleaned[k] = trimmed;
      continue;
    }
    cleaned[k] = v;
  }

  if (toolName === "search_restaurants") {
    if (typeof cleaned.query === "string") {
      const sanitizedQuery = sanitizeRestaurantSearchQuery(cleaned.query);
      if (sanitizedQuery) cleaned.query = sanitizedQuery;
      else delete cleaned.query;
    }
    for (const numKey of ["budget", "minRating", "limit"] as const) {
      const val = cleaned[numKey];
      if (val !== undefined && (typeof val !== "number" || !Number.isFinite(val) || val <= 0)) {
        delete cleaned[numKey];
      }
    }
    if (
      cleaned.offset !== undefined &&
      (typeof cleaned.offset !== "number" || !Number.isInteger(cleaned.offset) || cleaned.offset < 0)
    ) {
      delete cleaned.offset;
    }
    if (typeof cleaned.budget === "number") {
      cleaned.budget = Math.min(4, Math.max(1, Math.round(cleaned.budget)));
    }
    if (typeof cleaned.limit === "number") {
      cleaned.limit = Math.min(8, Math.max(1, Math.round(cleaned.limit)));
    }
  } else if (toolName === "get_menu") {
    if (typeof cleaned.query === "string" && isGenericMealQuery(cleaned.query)) {
      delete cleaned.query;
    }
    for (const posIntKey of ["minPrice", "maxPrice", "maxPrepMinutes"] as const) {
      const val = cleaned[posIntKey];
      if (val !== undefined && (typeof val !== "number" || !Number.isFinite(val) || val <= 0)) {
        delete cleaned[posIntKey];
      } else if (typeof val === "number") {
        cleaned[posIntKey] = Math.round(val);
      }
    }
    for (const spiceKey of ["minSpice", "maxSpice"] as const) {
      const val = cleaned[spiceKey];
      if (val !== undefined && (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 5)) {
        delete cleaned[spiceKey];
      } else if (typeof val === "number") {
        cleaned[spiceKey] = Math.round(val);
      }
    }
    if (Array.isArray(cleaned.excludeAllergens)) {
      const list = cleaned.excludeAllergens
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .map((x) => x.trim().toLowerCase());
      if (list.length > 0) cleaned.excludeAllergens = [...new Set(list)];
      else delete cleaned.excludeAllergens;
    }
  } else if (toolName === "add_to_cart") {
    const qty = cleaned.quantity;
    if (typeof qty !== "number" || !Number.isFinite(qty) || qty < 1) {
      cleaned.quantity = 1;
    } else {
      cleaned.quantity = Math.min(50, Math.round(qty));
    }
  }

  return cleaned;
}

export function isNoRepeatSearchInstruction(text: string): boolean {
  return /\b(do\s+not|don'?t)\s+repeat\b|\bwithout\s+repeating\b|\bno\s+(?:new|fresh|another)\s+(?:restaurant\s+|menu\s+)?search(?:es)?\b|\bdo\s+not\s+search\s+again\b|\buse\s+previous\b|\breuse\s+previous\b/i.test(
    text
  );
}

/**
 * Detects continuation requests like "Show me more vegetarian options",
 * "More options", or "Show me other dishes" so cached restaurants can be reused.
 */
export function isShowMoreOptionsRequest(text: string): boolean {
  return /\b(?:show\s+(?:me\s+)?more|more\s+(?:\w+\s+)?(?:options?|dishes?|restaurants?|items?|choices?)|other\s+(?:\w+\s+)?(?:options?|dishes?|restaurants?|items?)|any\s+more|anything\s+else|next\s+(?:options?|restaurants?))\b/i.test(
    text
  );
}

const RESTAURANT_QUERY_NOISE_WORDS = new Set([
  "veg",
  "vegetarian",
  "nonveg",
  "non-veg",
  "jain",
  "eggetarian",
  "egg",
  "spicy",
  "mild",
  "hot",
  "food",
  "foods",
  "dish",
  "dishes",
  "meal",
  "meals",
  "option",
  "options",
  "restaurant",
  "restaurants",
  "open",
  "now",
  "under",
  "below",
  "within",
  "max",
  "budget",
  "rs",
  "inr",
  "with",
  "for",
  "and",
  "or",
  "more",
  "other",
  "another",
  "some",
  "any",
  "good",
  "best",
  "light",
  "lunch",
  "dinner",
  "breakfast",
  "snacks",
  "snack",
]);

/**
 * Strips generic diet, spice, and price terms from `search_restaurants.query`
 * (since `search_restaurants.query` only matches restaurant ID/name/cuisine),
 * while preserving legitimate restaurant names, IDs, and cuisines.
 */
export function sanitizeRestaurantSearchQuery(query: string): string | undefined {
  const withoutPrice = query.replace(/(?:under|below|within|max)\s*(?:₹|rs\.?|inr)?\s*\d+/gi, " ");
  const kept = withoutPrice
    .trim()
    .split(/\s+/)
    .filter((token) => {
      const normalized = token.toLowerCase().replace(/[^a-z0-9-]/g, "");
      if (!normalized) return false;
      if (/^\d+$/.test(normalized)) return true; // Keep restaurant numbers like "9" or "21"
      return !RESTAURANT_QUERY_NOISE_WORDS.has(normalized);
    });
  const result = kept.join(" ").trim();
  return result.length > 0 ? result : undefined;
}

/**
 * Detects when the user starts a fresh/unrelated search so a one-off temporary
 * search filter (e.g. a temporary vegetarian search on a nonveg profile) is
 * not carried into unrelated future searches.
 */
export function isNewUnrelatedSearch(
  text: string,
  extracted: ActiveSearchConstraints,
  existing: ActiveSearchConstraints | undefined,
  savedDiet: UserProfile["diet"]
): boolean {
  if (!existing || isNoRepeatSearchInstruction(text)) return false;

  if (
    /^(?:new|fresh)\s+search\b|\b(?:new|fresh|different|another)\s+(?:food\s+)?search\b|\bstart\s+over\b|\breset\s+(?:search|filters?)\b/i.test(
      text
    )
  ) {
    return true;
  }

  // Switching to a different city without re-specifying a temporary diet resets stale search filters
  if (extracted.city && existing.city && extracted.city !== existing.city && !extracted.diet) {
    return true;
  }

  // Asking for meat/seafood items when saved profile is nonveg clears a stale temporary veg filter
  if (
    savedDiet === "nonveg" &&
    existing.diet &&
    existing.diet !== "nonveg" &&
    !extracted.diet &&
    /\b(chicken|mutton|fish|prawn|prawns|seafood|lamb|meat|keema)\b/i.test(text)
  ) {
    return true;
  }

  return false;
}

const KNOWN_CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

/**
 * Extracts explicit dietary, price, spice, city, and allergen constraints
 * from a user message so they are preserved across follow-up turns.
 */
export function extractConstraintsFromText(text: string): ActiveSearchConstraints {
  const lower = text.toLowerCase();
  const out: ActiveSearchConstraints = {};

  if (lower.includes("bangalore")) out.city = "Bengaluru";
  else {
    const foundCity = KNOWN_CITIES.find((c) => lower.includes(c.toLowerCase()));
    if (foundCity) out.city = foundCity;
  }

  if (/\bjain\b/.test(lower)) out.diet = "jain";
  else if (/\bnon[-\s]?veg\b/.test(lower)) out.diet = "nonveg";
  else if (/\b(eggetarian|egg\s+only)\b/.test(lower)) out.diet = "egg";
  else if (/\b(veg|vegetarian)\b/.test(lower)) out.diet = "veg";

  const priceMatch = /(?:under|below|max|within|budget)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i.exec(text);
  if (priceMatch) out.maxPrice = Number(priceMatch[1]);

  const explicitSpice = /(?:min(?:imum)?\s*spice|spice\s*(?:level)?\s*(?:>=|at\s*least|above|of)?)\s*(\d)/i.exec(
    text
  );
  if (explicitSpice) {
    out.minSpice = Math.min(5, Math.max(0, Number(explicitSpice[1])));
  } else if (/\bspicy\b/i.test(lower) && !/\bnot\s+spicy\b|\bmild\b|\bno\s+spice\b/i.test(lower)) {
    // "spicy" maps deterministically to >= 3 on the 0..5 scale
    out.minSpice = 3;
  } else if (/\bmild\b|\bnot\s+spicy\b|\bno\s+spice\b/i.test(lower)) {
    out.maxSpice = 2;
  }

  return out;
}

/**
 * Merges new constraints into existing session constraints without silently
 * relaxing previously established filters (e.g. minSpice=3 stays 3).
 */
export function mergeSearchConstraints(
  existing: ActiveSearchConstraints | undefined,
  incoming: ActiveSearchConstraints
): ActiveSearchConstraints {
  const merged: ActiveSearchConstraints = { ...existing };
  if (incoming.city !== undefined) merged.city = incoming.city;
  if (incoming.diet !== undefined) merged.diet = incoming.diet;
  if (incoming.maxPrice !== undefined) merged.maxPrice = incoming.maxPrice;
  if (incoming.minSpice !== undefined) {
    merged.minSpice = incoming.minSpice;
    delete merged.maxSpice;
  }
  if (incoming.maxSpice !== undefined) {
    merged.maxSpice = incoming.maxSpice;
    delete merged.minSpice;
  }
  if (incoming.excludeAllergens && incoming.excludeAllergens.length > 0) {
    merged.excludeAllergens = [
      ...new Set([...(existing?.excludeAllergens ?? []), ...incoming.excludeAllergens]),
    ];
  }
  return merged;
}

/**
 * Deterministic backend-aligned filter applied to menu items before caching
 * or returning them to the model so dishes below minSpice or above maxPrice
 * can never be mislabeled.
 */
export function filterMenuDishesDeterministically<
  T extends { spiceLevel: number; price: number; vegType: string; jainFriendly: boolean }
>(dishes: T[], constraints: ActiveSearchConstraints | undefined): T[] {
  if (!constraints) return dishes;
  return dishes.filter((d) => {
    if (constraints.minSpice !== undefined && d.spiceLevel < constraints.minSpice) return false;
    if (constraints.maxSpice !== undefined && d.spiceLevel > constraints.maxSpice) return false;
    if (constraints.maxPrice !== undefined && d.price > constraints.maxPrice) return false;
    if (constraints.diet === "veg" && d.vegType !== "veg") return false;
    if (constraints.diet === "jain" && (!d.jainFriendly || d.vegType !== "veg")) return false;
    if (constraints.diet === "egg" && d.vegType === "nonveg") return false;
    return true;
  });
}

export function summarizeToolResult(name: string, ok: boolean, data?: Record<string, unknown>): string {
  if (!ok) {
    return String(data?.message ?? "Tool returned an error");
  }
  switch (name) {
    case "search_restaurants":
      return `Found ${String(data?.total ?? 0)} restaurant(s)`;
    case "get_menu":
      return `Loaded ${String(data?.total ?? 0)} safe menu item(s)`;
    case "add_to_cart":
      return `Cart updated (${String(data?.itemCount ?? 0)} item(s), ₹${String((data?.pricing as any)?.total ?? 0)})`;
    case "view_cart":
      return `Cart: ${String(data?.itemCount ?? 0)} item(s), ₹${String((data?.pricing as any)?.total ?? 0)}`;
    case "preview_order":
      return `Preview ready (₹${String((data?.pricing as any)?.total ?? 0)})`;
    case "place_order":
      return `Order ${String(data?.id ?? "")} placed (${String(data?.status ?? "PLACED")})`;
    case "track_order":
      return `Order ${String(data?.id ?? "")}: ${String(data?.status ?? "UNKNOWN")}`;
    case "cancel_order":
      return `Order ${String(data?.id ?? "")} cancelled`;
    default:
      return "Completed";
  }
}

/**
 * Compresses MCP tool outputs before sending them to Groq so large restaurant
 * lists or 25-item menus do not blow the 8,000 TPM budget.
 * Strips untrusted descriptions/warnings while preserving exact IDs, names,
 * prices, dietary labels, spice levels, and allergen info.
 */
export function compactToolResultForModel(
  toolName: string,
  ok: boolean,
  data: Record<string, unknown> | undefined,
  fallbackText: string,
  maxItems = 8
): string {
  if (!ok) {
    return JSON.stringify({
      ok: false,
      code: data?.code ?? "TOOL_ERROR",
      message: data?.message ?? fallbackText,
    });
  }
  if (!data) return fallbackText.slice(0, 600);

  switch (toolName) {
    case "search_restaurants": {
      const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
      const compact = items.slice(0, maxItems).map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        priceBand: r.priceBand,
        isOpen: r.isOpen,
        openHours: r.openHours,
      }));
      return JSON.stringify({
        total: data.total ?? items.length,
        showing: compact.length,
        restaurants: compact,
      });
    }

    case "get_menu": {
      const rest = (data.restaurant ?? {}) as Record<string, unknown>;
      const applied = (data.appliedFilters ?? {}) as Record<string, unknown>;
      const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
      const compact = items.slice(0, maxItems).map((d) => {
        const allergensList = Array.isArray(d.allergens) ? d.allergens.map(String).filter(Boolean) : [];
        return {
          id: d.id,
          name: d.name,
          price: d.price,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          prepMinutes: d.prepMinutes,
          rating: d.rating,
          allergens: allergensList,
          dishAllergensLabel:
            allergensList.length > 0
              ? `Contains: ${allergensList.join(", ")}`
              : "Ingredient/allergen info incomplete in catalog (do not assume allergen-free)",
          ...((d.safety as any)?.allergenCheck?.uncertain ? { allergenUncertain: true } : {}),
        };
      });
      return JSON.stringify({
        restaurant: { id: rest.id, name: rest.name, city: rest.city, isOpen: rest.isOpen },
        customerAllergyState: applied.allergiesUnknown ? "UNKNOWN" : undefined,
        total: data.total ?? items.length,
        showing: compact.length,
        dishes: compact,
      });
    }

    case "add_to_cart":
    case "view_cart": {
      const rest = data.restaurant as Record<string, unknown> | null;
      const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
      return JSON.stringify({
        itemCount: data.itemCount ?? 0,
        restaurant: rest ? { id: rest.id, name: rest.name, isOpen: rest.isOpen } : null,
        items: items.map((i) => ({
          dishId: i.dishId,
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          lineTotal: i.lineTotal,
          allergens: i.allergens,
        })),
        pricing: data.pricing,
        warnings: data.warnings,
      });
    }

    case "preview_order": {
      const rest = (data.restaurant ?? {}) as Record<string, unknown>;
      const etaMinutes = (data.eta as any)?.totalEtaMinutes ?? null;
      return JSON.stringify({
        previewId: data.previewId,
        restaurant: { id: rest.id, name: rest.name },
        items: data.items,
        pricing: data.pricing,
        etaMinutes,
        deliveryEtaVerified: etaMinutes !== null,
        ...(etaMinutes === null
          ? { deliveryEtaNote: "Delivery time cannot currently be verified (no backend ETA)." }
          : {}),
        deliveryAddress: data.deliveryAddress,
        requiresConfirmation: data.requiresConfirmation,
        requiresHighValueConfirm: data.requiresHighValueConfirm,
        warnings: data.warnings,
      });
    }

    case "place_order":
    case "track_order":
    case "cancel_order": {
      const rest = (data.restaurant ?? {}) as Record<string, unknown>;
      return JSON.stringify({
        id: data.id,
        status: data.status,
        canCancel: data.canCancel,
        restaurant: { id: rest.id, name: rest.name },
        items: data.items,
        total: (data.pricing as any)?.total,
        etaMinutes: data.etaMinutes,
        deliveryAddress: data.deliveryAddress,
      });
    }

    default:
      return JSON.stringify(data).slice(0, 1000);
  }
}

/**
 * Windows conversation history to recent turns and summarizes older turns
 * concisely so multi-turn chats stay well under Groq's TPM limit.
 */
export function compactConversationHistory(
  messages: ConversationTurn[],
  recentLimit = 6
): { summaryNote: string | null; recentMessages: ConversationTurn[] } {
  if (messages.length <= recentLimit) {
    return { summaryNote: null, recentMessages: messages };
  }

  const older = messages.slice(0, messages.length - recentLimit);
  const recentMessages = messages.slice(-recentLimit);

  const userSnippets = older
    .filter((m) => m.role === "user")
    .map((m) => m.content.trim().slice(0, 60))
    .slice(-4);

  const summaryNote =
    userSnippets.length > 0
      ? `Earlier user requests in this chat: ${userSnippets.join(" | ")}`
      : null;

  return { summaryNote, recentMessages };
}

export function updateMemoryFromToolResult(
  memory: ChatMemory,
  toolName: string,
  ok: boolean,
  data: Record<string, unknown> | undefined,
  emit: (event: OrchestratorEvent) => void
): void {
  if (!ok || !data) return;

  if (toolName === "search_restaurants") {
    const rawItems = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    // Never overwrite a valid non-empty restaurant cache with an empty 0-result search
    if (rawItems.length === 0 && memory.cachedRestaurants && memory.cachedRestaurants.length > 0) {
      return;
    }
    const cached: CachedRestaurantSummary[] = rawItems.slice(0, 8).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      city: String(r.city),
      cuisine: String(r.cuisine),
      rating: Number(r.rating ?? 0),
      priceBand: Number(r.priceBand ?? 1),
      isOpen: Boolean(r.isOpen),
      openHours: String(r.openHours ?? ""),
    }));
    memory.cachedRestaurants = cached;
    emit({ type: "memory", memory: { ...memory } });
  } else if (toolName === "get_menu") {
    const rest = (data.restaurant ?? {}) as Record<string, unknown>;
    const restId = typeof rest.id === "string" ? rest.id : "";
    const rawItems = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    if (restId && rawItems.length > 0) {
      const dishes: CachedDishSummary[] = filterMenuDishesDeterministically(
        rawItems.slice(0, 10).map((d) => ({
          id: String(d.id),
          name: String(d.name),
          price: Number(d.price ?? 0),
          vegType: String(d.vegType ?? "veg"),
          jainFriendly: Boolean(d.jainFriendly),
          spiceLevel: Number(d.spiceLevel ?? 0),
          prepMinutes: Number(d.prepMinutes ?? 0),
          rating: Number(d.rating ?? 0),
          allergens: Array.isArray(d.allergens) ? d.allergens.map(String) : [],
        })),
        memory.activeConstraints
      );
      if (dishes.length > 0) {
        const prev = memory.cachedMenus ?? {};
        const nextEntries: Array<[string, CachedMenuEntry]> = [
          ...Object.entries(prev).filter(([k]) => k !== restId),
          [
            restId,
            {
              restaurant: {
                id: restId,
                name: String(rest.name ?? restId),
                city: String(rest.city ?? ""),
                isOpen: Boolean(rest.isOpen),
              },
              dishes,
            },
          ] as [string, CachedMenuEntry],
        ].slice(-3);
        memory.cachedMenus = Object.fromEntries(nextEntries);
        memory.lastRestaurantId = restId;
        memory.lastRestaurantName = String(rest.name ?? restId);
        emit({ type: "memory", memory: { ...memory } });
      }
    }
  } else if (toolName === "add_to_cart") {
    memory.activePreviewId = undefined;
    memory.activePreviewTotal = undefined;
    memory.requiresHighValueConfirm = undefined;
    memory.highValueAcknowledged = undefined;
    emit({ type: "cart_updated" });
    emit({ type: "memory", memory: { ...memory } });
  } else if (toolName === "preview_order") {
    memory.activePreviewId = typeof data.previewId === "string" ? data.previewId : undefined;
    memory.activePreviewTotal = Number((data.pricing as any)?.total ?? 0);
    memory.requiresHighValueConfirm = Boolean(data.requiresHighValueConfirm);
    memory.highValueAcknowledged = false;
    if (typeof data.deliveryAddress === "string") {
      memory.deliveryAddress = data.deliveryAddress;
    }
    emit({ type: "memory", memory: { ...memory } });
  } else if (toolName === "place_order") {
    memory.activePreviewId = undefined;
    memory.activePreviewTotal = undefined;
    memory.requiresHighValueConfirm = undefined;
    memory.highValueAcknowledged = undefined;
    if (typeof data.id === "string") {
      memory.lastOrderId = data.id;
    }
    emit({ type: "cart_updated" });
    emit({ type: "order_updated", orderId: memory.lastOrderId });
    emit({ type: "memory", memory: { ...memory } });
  } else if (toolName === "cancel_order") {
    emit({
      type: "order_updated",
      orderId: typeof data.id === "string" ? data.id : undefined,
    });
  }
}

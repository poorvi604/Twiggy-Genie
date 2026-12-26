import type { UserProfile } from "../session";
import type { McpToolCallResult, McpToolDefinition } from "../mcp-client";

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ActiveSearchConstraints {
  city?: string;
  diet?: "veg" | "egg" | "nonveg" | "jain";
  maxPrice?: number;
  minSpice?: number;
  maxSpice?: number;
  excludeAllergens?: string[];
}

export interface CachedRestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  priceBand: number;
  isOpen: boolean;
  openHours: string;
}

export interface CachedDishSummary {
  id: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  prepMinutes: number;
  rating: number;
  allergens: string[];
}

export interface CachedMenuEntry {
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
  };
  dishes: CachedDishSummary[];
}

export interface ChatMemory {
  lastCity?: string;
  lastCuisine?: string;
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  lastDishes?: Array<{ id: string; name: string; price: number; restaurantId: string }>;
  activeConstraints?: ActiveSearchConstraints;
  cachedRestaurants?: CachedRestaurantSummary[];
  cachedMenus?: Record<string, CachedMenuEntry>;
  activePreviewId?: string;
  activePreviewTotal?: number;
  requiresHighValueConfirm?: boolean;
  highValueAcknowledged?: boolean;
  lastOrderId?: string;
  deliveryAddress?: string;
}

export type OrchestratorEvent =
  | { type: "token"; content: string }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; ok: boolean; summary: string; result: unknown }
  | { type: "cart_updated" }
  | { type: "order_updated"; orderId?: string }
  | { type: "memory"; memory: ChatMemory }
  | { type: "usage"; promptTokens: number; completionTokens: number; totalTokens: number }
  | { type: "error"; message: string };

export interface AiTurnInput {
  messages: ConversationTurn[];
  user: UserProfile;
  memory: ChatMemory;
  callMcpTool: (name: string, args: Record<string, unknown>) => Promise<McpToolCallResult>;
  listMcpTools?: () => Promise<McpToolDefinition[]>;
  emit: (event: OrchestratorEvent) => void;
}

/**
 * Provider-agnostic AI interface.
 * Phase 5 uses Phase5McpOrchestrator (deterministic + MCP tools).
 * Phase 6 drops in GroqAiProvider implementing this exact same contract.
 */
export interface AiProvider {
  readonly id: string;
  runTurn(input: AiTurnInput): Promise<void>;
}

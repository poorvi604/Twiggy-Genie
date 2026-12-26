import type { ChatMemory } from "@/lib/ai/types";

export type ToolExecutionStatus = "running" | "completed" | "error";

export interface ToolActivityItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: ToolExecutionStatus;
  summary?: string;
  result?: unknown;
}

export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolActivityItem[];
  isStreaming?: boolean;
  error?: string;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: UiMessage[];
  memory: ChatMemory;
  updatedAt: string;
}

export interface CartItemView {
  id: string;
  dishId: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  prepMinutes: number;
  quantity: number;
  lineTotal: number;
}

export interface CartData {
  id: string;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
  } | null;
  items: CartItemView[];
  itemCount: number;
  pricing: {
    subtotal: number;
    taxRatePercent: number;
    taxes: number;
    deliveryCharges: number;
    total: number;
    currency: "INR";
    note?: string;
  };
  warnings: string[];
}

export interface OrderPreviewData {
  previewId: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
  };
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  pricing: CartData["pricing"];
  eta: {
    distanceKm: number;
    prepMinutes: number;
    travelMinutes: number;
    totalEtaMinutes: number;
  } | null;
  etaNote?: string;
  deliveryAddress: string;
  requiresConfirmation: boolean;
  requiresHighValueConfirm: boolean;
  highValueWarning?: string;
  warnings: string[];
  expiresAt: string;
}

export interface OrderData {
  id: string;
  status: "PLACED" | "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  canCancel: boolean;
  nextSimulatedStatus: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
  };
  pricing: CartData["pricing"];
  etaMinutes: number | null;
  deliveryAddress: string;
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  statusHistory: Array<{
    id: string;
    status: string;
    note: string | null;
    createdAt: string;
  }>;
  placedAt: string;
}

import type { ApiErrorBody } from "@twiggy/shared";

export class CommerceApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "CommerceApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface SearchRestaurantsParams {
  q?: string;
  city?: string;
  cuisine?: string;
  budget?: number;
  minRating?: number;
  available?: boolean;
  limit?: number;
  offset?: number;
}

export interface GetMenuParams {
  restaurantId: string;
  q?: string;
  diet?: "veg" | "egg" | "eggetarian" | "nonveg" | "jain";
  jainOnly?: boolean;
  excludeAllergens?: string[];
  minSpice?: number;
  maxSpice?: number;
  minPrice?: number;
  maxPrice?: number;
  maxPrepMinutes?: number;
  deliveryLat?: number;
  deliveryLng?: number;
  sortBy?: "rating_desc" | "price_asc" | "price_desc" | "prep_asc" | "name_asc";
}

export interface AddToCartParams {
  dishId: string;
  quantity: number;
}

export interface PreviewOrderParams {
  deliveryAddress: string;
  deliveryLat?: number;
  deliveryLng?: number;
  maxEtaMinutes?: number;
  maxTotal?: number;
}

export interface PlaceOrderParams {
  previewId: string;
  confirmed: true;
  highValueConfirmed?: boolean;
}

export interface CancelOrderParams {
  orderId: string;
  reason?: string;
}

function buildQuery(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) sp.set(key, value.join(","));
    } else {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

/**
 * Thin typed HTTP client forwarding the caller's verified Bearer token to
 * Twiggy Commerce API (apps/api). Zero business logic is duplicated here.
 */
export class CommerceClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number
  ) {}

  private async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    token: string,
    body?: unknown
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as
        | { data?: T }
        | ApiErrorBody
        | null;

      if (!response.ok) {
        const errObj = payload && "error" in payload ? payload.error : undefined;
        throw new CommerceApiError(
          response.status,
          errObj?.code ?? "INTERNAL_ERROR",
          errObj?.message ?? `Commerce API request failed with status ${response.status}`,
          errObj?.details
        );
      }

      if (payload && "data" in payload) {
        return payload.data as T;
      }
      return payload as T;
    } catch (error) {
      if (error instanceof CommerceApiError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new CommerceApiError(504, "INTERNAL_ERROR", "Commerce API request timed out");
      }
      throw new CommerceApiError(
        502,
        "INTERNAL_ERROR",
        "Unable to reach Twiggy Commerce API"
      );
    } finally {
      clearTimeout(timer);
    }
  }

  getMe(token: string) {
    return this.request<Record<string, unknown>>("GET", "/api/me", token);
  }

  searchRestaurants(token: string, params: SearchRestaurantsParams) {
    const qs = buildQuery({
      q: params.q,
      city: params.city,
      cuisine: params.cuisine,
      budget: params.budget,
      minRating: params.minRating,
      available: params.available,
      limit: params.limit,
      offset: params.offset,
    });
    return this.request<Record<string, unknown>>("GET", `/api/restaurants${qs}`, token);
  }

  getMenu(token: string, params: GetMenuParams) {
    const qs = buildQuery({
      q: params.q,
      diet: params.diet,
      jainOnly: params.jainOnly,
      excludeAllergens: params.excludeAllergens,
      minSpice: params.minSpice,
      maxSpice: params.maxSpice,
      minPrice: params.minPrice,
      maxPrice: params.maxPrice,
      maxPrepMinutes: params.maxPrepMinutes,
      deliveryLat: params.deliveryLat,
      deliveryLng: params.deliveryLng,
      sortBy: params.sortBy,
    });
    const encodedId = encodeURIComponent(params.restaurantId);
    return this.request<Record<string, unknown>>("GET", `/api/restaurants/${encodedId}/menu${qs}`, token);
  }

  addToCart(token: string, params: AddToCartParams) {
    return this.request<Record<string, unknown>>("POST", "/api/cart/items", token, {
      dishId: params.dishId,
      quantity: params.quantity,
    });
  }

  viewCart(token: string) {
    return this.request<Record<string, unknown>>("GET", "/api/cart", token);
  }

  previewOrder(token: string, params: PreviewOrderParams) {
    return this.request<Record<string, unknown>>("POST", "/api/orders/preview", token, params);
  }

  placeOrder(token: string, params: PlaceOrderParams) {
    return this.request<Record<string, unknown>>("POST", "/api/orders", token, {
      previewId: params.previewId,
      confirmed: params.confirmed,
      highValueConfirmed: params.highValueConfirmed ?? false,
    });
  }

  trackOrder(token: string, orderId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/api/orders/${encodeURIComponent(orderId)}`,
      token
    );
  }

  cancelOrder(token: string, params: CancelOrderParams) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/api/orders/${encodeURIComponent(params.orderId)}/cancel`,
      token,
      params.reason ? { reason: params.reason } : {}
    );
  }
}

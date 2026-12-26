export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RESTAURANT_CLOSED"
  | "OUTSIDE_OPEN_HOURS"
  | "DIET_CONFLICT"
  | "ALLERGEN_CONFLICT"
  | "CART_EMPTY"
  | "DIFFERENT_RESTAURANT"
  | "PREVIEW_EXPIRED"
  | "PREVIEW_CONSUMED"
  | "STALE_CART_PREVIEW"
  | "CONFIRMATION_REQUIRED"
  | "HIGH_VALUE_RECONFIRM_REQUIRED"
  | "BUDGET_EXCEEDED"
  | "ETA_EXCEEDED"
  | "INVALID_ORDER_TRANSITION"
  | "ORDER_NOT_CANCELLABLE"
  | "INTERNAL_ERROR";

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

export interface ApiSuccessBody<T> {
  data: T;
}

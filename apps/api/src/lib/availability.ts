import { isWithinOpenHours } from "@twiggy/shared";
import { AppError } from "./errors.js";

export interface RestaurantAvailabilityInput {
  id: string;
  name: string;
  isOpen: boolean;
  openHours: string;
}

export interface AvailabilityResult {
  isOpen: boolean;
  withinOpenHours: boolean;
  acceptingOrders: boolean;
  reason?: string;
}

/**
 * Evaluates restaurant availability using BOTH the dataset `is_open` flag
 * AND `open_hours` (correctly handling overnight windows like 18:00-02:00).
 */
export function evaluateRestaurantAvailability(
  restaurant: RestaurantAvailabilityInput,
  enforceOpenHours: boolean,
  checkTime: Date | number = new Date()
): AvailabilityResult {
  const withinOpenHours = isWithinOpenHours(restaurant.openHours, checkTime);

  if (!restaurant.isOpen) {
    return {
      isOpen: false,
      withinOpenHours,
      acceptingOrders: false,
      reason: `${restaurant.name} (${restaurant.id}) is currently marked closed and is not accepting orders.`,
    };
  }

  if (enforceOpenHours && !withinOpenHours) {
    return {
      isOpen: true,
      withinOpenHours: false,
      acceptingOrders: false,
      reason: `${restaurant.name} (${restaurant.id}) is outside its opening hours (${restaurant.openHours} IST).`,
    };
  }

  return {
    isOpen: true,
    withinOpenHours,
    acceptingOrders: true,
  };
}

export function assertRestaurantAcceptingOrders(
  restaurant: RestaurantAvailabilityInput,
  enforceOpenHours: boolean,
  checkTime: Date | number = new Date()
): void {
  const status = evaluateRestaurantAvailability(restaurant, enforceOpenHours, checkTime);
  if (!status.isOpen) {
    throw new AppError(409, "RESTAURANT_CLOSED", status.reason ?? "Restaurant is closed");
  }
  if (!status.acceptingOrders) {
    throw new AppError(409, "OUTSIDE_OPEN_HOURS", status.reason ?? "Restaurant is outside opening hours");
  }
}

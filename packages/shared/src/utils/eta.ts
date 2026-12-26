export interface Coordinates {
  lat: number;
  lng: number;
}

export interface EtaBreakdown {
  distanceKm: number;
  prepMinutes: number;
  travelMinutes: number;
  totalEtaMinutes: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Haversine great-circle distance in kilometers between two coordinates.
 */
export function calculateDistanceKm(from: Coordinates, to: Coordinates): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(from.lat)) *
      Math.cos(toRadians(to.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

/**
 * Calculates delivery ETA = prep_minutes + travel time from restaurant coords
 * to user delivery coords (matching README.md formula).
 *
 * Uses a conservative default urban speed (20 km/h) and a 1.3x road factor
 * to avoid underestimating city traffic.
 */
export function calculateDeliveryEta(
  prepMinutes: number,
  restaurantCoords: Coordinates,
  deliveryCoords: Coordinates,
  options?: { averageSpeedKmh?: number; roadFactor?: number; minTravelMinutes?: number }
): EtaBreakdown {
  const averageSpeedKmh = options?.averageSpeedKmh ?? 20;
  const roadFactor = options?.roadFactor ?? 1.3;
  const minTravelMinutes = options?.minTravelMinutes ?? 5;

  const straightLineKm = calculateDistanceKm(restaurantCoords, deliveryCoords);
  const roadDistanceKm = straightLineKm * roadFactor;
  const rawTravelMinutes = (roadDistanceKm / averageSpeedKmh) * 60;
  const travelMinutes = Math.max(minTravelMinutes, Math.ceil(rawTravelMinutes));

  return {
    distanceKm: straightLineKm,
    prepMinutes,
    travelMinutes,
    totalEtaMinutes: prepMinutes + travelMinutes,
  };
}

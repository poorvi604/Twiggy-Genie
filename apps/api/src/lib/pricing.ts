import type { AppEnv } from "../config/env.js";

export interface PricingBreakdown {
  subtotal: number;
  taxRatePercent: number;
  taxes: number;
  deliveryCharges: number;
  total: number;
  currency: "INR";
  note?: string;
}

/**
 * Authoritative server-side pricing calculator.
 * Never trusts prices, taxes, or totals sent by a client.
 *
 * Defaults to TAX_RATE_PERCENT=0 and DELIVERY_CHARGE_INR=0 because the
 * source dataset contains no restaurant tax or delivery fee columns.
 */
export function calculatePricing(
  subtotal: number,
  env: Pick<AppEnv, "taxRatePercent" | "deliveryChargeInr">
): PricingBreakdown {
  const safeSubtotal = Math.max(0, Math.round(subtotal));
  const taxes = safeSubtotal > 0 ? Math.round((safeSubtotal * env.taxRatePercent) / 100) : 0;
  const deliveryCharges = safeSubtotal > 0 ? env.deliveryChargeInr : 0;
  const total = safeSubtotal + taxes + deliveryCharges;

  return {
    subtotal: safeSubtotal,
    taxRatePercent: env.taxRatePercent,
    taxes,
    deliveryCharges,
    total,
    currency: "INR",
    ...(env.taxRatePercent === 0 && env.deliveryChargeInr === 0
      ? {
          note: "Dataset does not include tax or delivery fee rates; set TAX_RATE_PERCENT and DELIVERY_CHARGE_INR to apply platform charges.",
        }
      : {}),
  };
}

import { z } from "zod";
import { ORDER_STATUSES } from "../constants/order-status.js";

export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export const OrderPreviewRequestSchema = z.object({
  deliveryAddress: z.string().trim().min(5, "Please provide a delivery address").max(300),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  /**
   * Optional user delivery deadline in minutes; enforced in backend code when
   * delivery coordinates are provided.
   */
  maxEtaMinutes: z.number().int().positive().max(240).optional(),
  /**
   * Optional budget constraint in INR rupees.
   */
  maxTotal: z.number().int().positive().optional(),
});

export type OrderPreviewRequest = z.infer<typeof OrderPreviewRequestSchema>;

/**
 * Confirmation-gated order placement schema.
 * Orders can ONLY be created from a valid OrderPreview with explicit confirmation.
 */
export const PlaceOrderRequestSchema = z.object({
  previewId: z.string().trim().min(1, "previewId is required"),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: "Explicit user confirmation (confirmed: true) is required to place an order" }),
  }),
  /**
   * Required when preview.total > HIGH_VALUE_ORDER_THRESHOLD_INR (2000 INR).
   */
  highValueConfirmed: z.boolean().optional().default(false),
});

export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequestSchema>;

export const CancelOrderRequestSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const OrderIdParamsSchema = z.object({
  id: z.string().trim().min(1),
});

import { z } from "zod";
import { DishIdSchema } from "./restaurant.schema.js";

export const AddCartItemSchema = z.object({
  dishId: DishIdSchema,
  quantity: z.number().int().min(1).max(50).default(1),
  /**
   * Optional flag to explicitly confirm adding items even when a user has
   * dietary/allergen preferences set — blocked by default on conflicts.
   */
  dietOverrideConfirmed: z.boolean().optional().default(false),
});

export type AddCartItemInput = z.infer<typeof AddCartItemSchema>;

export const UpdateCartItemSchema = z.object({
  /**
   * Setting quantity to 0 removes the item from the cart.
   */
  quantity: z.number().int().min(0).max(50),
});

export type UpdateCartItemInput = z.infer<typeof UpdateCartItemSchema>;

export const RemoveCartItemParamsSchema = z.object({
  dishId: DishIdSchema,
});

export type RemoveCartItemParams = z.infer<typeof RemoveCartItemParamsSchema>;

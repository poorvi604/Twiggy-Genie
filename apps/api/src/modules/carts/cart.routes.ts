import { Router, type RequestHandler } from "express";
import {
  AddCartItemSchema,
  RemoveCartItemParamsSchema,
  UpdateCartItemSchema,
} from "@twiggy/shared";
import { validateBody, validateParams } from "../../middleware/validate.js";
import type { CartController } from "./cart.controller.js";

export function createCartRouter(controller: CartController, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", controller.getOrCreateCart);
  router.post("/", controller.createCart);
  router.delete("/", controller.clearCart);
  router.post("/items", validateBody(AddCartItemSchema), controller.addItem);
  router.patch(
    "/items/:dishId",
    validateParams(RemoveCartItemParamsSchema),
    validateBody(UpdateCartItemSchema),
    controller.updateItem
  );
  router.delete(
    "/items/:dishId",
    validateParams(RemoveCartItemParamsSchema),
    controller.removeItem
  );

  return router;
}

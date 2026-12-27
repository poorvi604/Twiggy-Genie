import { Router, type RequestHandler } from "express";
import {
  CancelOrderRequestSchema,
  OrderIdParamsSchema,
  OrderPreviewRequestSchema,
  PlaceOrderRequestSchema,
} from "@twiggy/shared";
import { validateBody, validateParams } from "../../middleware/validate.js";
import type { OrderController } from "./order.controller.js";

export function createOrderRouter(controller: OrderController, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  router.post("/preview", validateBody(OrderPreviewRequestSchema), controller.previewOrder);
  router.post("/", validateBody(PlaceOrderRequestSchema), controller.placeOrder);
  router.get("/", controller.listOrders);
  router.get("/:id", validateParams(OrderIdParamsSchema), controller.getOrderById);
  router.post(
    "/:id/cancel",
    validateParams(OrderIdParamsSchema),
    validateBody(CancelOrderRequestSchema.default({})),
    controller.cancelOrder
  );
  router.post("/:id/simulate", validateParams(OrderIdParamsSchema), controller.simulateOrder);
  router.post("/:id/reorder", validateParams(OrderIdParamsSchema), controller.reorderOrder);

  return router;
}

import { Router, type RequestHandler } from "express";
import { validateParams, validateQuery } from "../../middleware/validate.js";
import {
  ApiDishSearchSchema,
  ApiMenuQuerySchema,
  ApiRestaurantSearchSchema,
  IdParamSchema,
} from "./restaurant.schema.js";
import type { RestaurantController } from "./restaurant.controller.js";

export function createCatalogRouters(controller: RestaurantController, optionalAuth: RequestHandler) {
  const restaurantsRouter = Router();
  restaurantsRouter.get("/", optionalAuth, validateQuery(ApiRestaurantSearchSchema), controller.searchRestaurants);
  restaurantsRouter.get("/:id", optionalAuth, validateParams(IdParamSchema), controller.getRestaurantById);
  restaurantsRouter.get(
    "/:id/menu",
    optionalAuth,
    validateParams(IdParamSchema),
    validateQuery(ApiMenuQuerySchema),
    controller.getRestaurantMenu
  );

  const dishesRouter = Router();
  dishesRouter.get("/", optionalAuth, validateQuery(ApiDishSearchSchema), controller.searchDishes);
  dishesRouter.get("/:id", optionalAuth, validateParams(IdParamSchema), controller.getDishById);

  return { restaurantsRouter, dishesRouter };
}

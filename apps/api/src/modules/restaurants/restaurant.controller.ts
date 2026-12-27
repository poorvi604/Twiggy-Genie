import type { RequestHandler } from "express";
import type { ApiDishSearchQuery, ApiMenuQuery, ApiRestaurantSearchQuery } from "./restaurant.schema.js";
import type { RestaurantService } from "./restaurant.service.js";

export class RestaurantController {
  constructor(private readonly service: RestaurantService) {}

  searchRestaurants: RequestHandler = async (req, res) => {
    const query = res.locals.validatedQuery as ApiRestaurantSearchQuery;
    const result = await this.service.searchRestaurants(query, req.user);
    res.json({ data: result });
  };

  getRestaurantById: RequestHandler = async (_req, res) => {
    const { id } = res.locals.validatedParams as { id: string };
    const result = await this.service.getRestaurantById(id);
    res.json({ data: result });
  };

  getRestaurantMenu: RequestHandler = async (req, res) => {
    const { id } = res.locals.validatedParams as { id: string };
    const query = res.locals.validatedQuery as ApiMenuQuery;
    const result = await this.service.getRestaurantMenu(id, query, req.user);
    res.json({ data: result });
  };

  searchDishes: RequestHandler = async (req, res) => {
    const query = res.locals.validatedQuery as ApiDishSearchQuery;
    const result = await this.service.searchDishes(query, req.user);
    res.json({ data: result });
  };

  getDishById: RequestHandler = async (req, res) => {
    const { id } = res.locals.validatedParams as { id: string };
    const result = await this.service.getDishById(id, req.user);
    res.json({ data: result });
  };
}

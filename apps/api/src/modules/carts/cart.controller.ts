import type { RequestHandler } from "express";
import type { AddCartItemInput, UpdateCartItemInput } from "@twiggy/shared";
import { AppError } from "../../lib/errors.js";
import type { CartService } from "./cart.service.js";

export class CartController {
  constructor(private readonly service: CartService) {}

  getOrCreateCart: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const cart = await this.service.getOrCreateCart(req.user);
    res.json({ data: cart });
  };

  createCart: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const cart = await this.service.getOrCreateCart(req.user);
    res.status(201).json({ data: cart });
  };

  addItem: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const input = res.locals.validatedBody as AddCartItemInput;
    const cart = await this.service.addItem(req.user, input);
    res.status(201).json({ data: cart });
  };

  updateItem: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { dishId } = res.locals.validatedParams as { dishId: string };
    const { quantity } = res.locals.validatedBody as UpdateCartItemInput;
    const cart = await this.service.updateItemQuantity(req.user, dishId, quantity);
    res.json({ data: cart });
  };

  removeItem: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { dishId } = res.locals.validatedParams as { dishId: string };
    const cart = await this.service.removeItem(req.user, dishId);
    res.json({ data: cart });
  };

  clearCart: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const cart = await this.service.clearCart(req.user);
    res.json({ data: cart });
  };
}

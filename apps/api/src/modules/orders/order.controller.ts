import type { RequestHandler } from "express";
import type { OrderPreviewRequest, PlaceOrderRequest } from "@twiggy/shared";
import { AppError } from "../../lib/errors.js";
import type { OrderService } from "./order.service.js";

export class OrderController {
  constructor(private readonly service: OrderService) {}

  previewOrder: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const input = res.locals.validatedBody as OrderPreviewRequest;
    const preview = await this.service.createPreview(req.user, input);
    res.status(201).json({ data: preview });
  };

  placeOrder: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const input = res.locals.validatedBody as PlaceOrderRequest;
    const order = await this.service.placeOrder(req.user, input);
    res.status(201).json({ data: order });
  };

  listOrders: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const orders = await this.service.listOrders(req.user);
    res.json({ data: orders });
  };

  getOrderById: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const order = await this.service.getOrderById(req.user, id);
    res.json({ data: order });
  };

  cancelOrder: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const { reason } = (res.locals.validatedBody ?? {}) as { reason?: string };
    const order = await this.service.cancelOrder(req.user, id, reason);
    res.json({ data: order });
  };

  simulateOrder: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const order = await this.service.simulateNextStatus(req.user, id);
    res.json({ data: order });
  };

  reorderOrder: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const result = await this.service.reorderToCart(req.user, id);
    res.status(200).json({ data: result });
  };
}

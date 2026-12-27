import type { Prisma, PrismaClient, User } from "@prisma/client";
import {
  HIGH_VALUE_ORDER_THRESHOLD_INR,
  calculateDeliveryEta,
  canCancelOrderStatus,
  checkDishAllergens,
  getNextSimulatedOrderStatus,
  isDishCompatibleWithDiet,
  type DietProfile,
  type OrderPreviewRequest,
  type OrderStatus,
  type PlaceOrderRequest,
} from "@twiggy/shared";
import type { AppEnv } from "../../config/env.js";
import { assertRestaurantAcceptingOrders } from "../../lib/availability.js";
import { AppError } from "../../lib/errors.js";
import { calculatePricing } from "../../lib/pricing.js";
import { CartService } from "../carts/cart.service.js";
import { serializeRestaurant } from "../restaurants/restaurant.service.js";

const PREVIEW_TTL_MINUTES = 15;

function asDietProfile(diet: string | null | undefined): DietProfile | undefined {
  if (diet === "veg" || diet === "egg" || diet === "nonveg" || diet === "jain") {
    return diet;
  }
  return undefined;
}

export class OrderService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: AppEnv
  ) {}

  private validateCartItemsSafety(
    items: Array<{
      quantity: number;
      dish: {
        id: string;
        name: string;
        vegType: "veg" | "egg" | "nonveg";
        jainFriendly: boolean;
        allergens: string[];
        price: number;
        prepMinutes: number;
      };
    }>,
    user: User
  ): string[] {
    const userDiet = asDietProfile(user.diet);
    const warnings: string[] = [];
    if (user.allergiesUnknown && items.length > 0) {
      warnings.push(
        "Allergy preferences have not been provided (UNKNOWN). Missing or empty catalog allergen data cannot be verified as allergen-free."
      );
    }

    for (const item of items) {
      if (userDiet && !isDishCompatibleWithDiet(item.dish, userDiet)) {
        throw new AppError(
          422,
          "DIET_CONFLICT",
          `"${item.dish.name}" (${item.dish.id}) conflicts with your dietary profile (${userDiet}).`
        );
      }
      const allergenCheck = checkDishAllergens(item.dish, user.allergens ?? []);
      if (!allergenCheck.safe) {
        const matched = [
          ...allergenCheck.matchedExplicit,
          ...allergenCheck.matchedConservativeByName.map((a) => `${a} (conservative name check)`),
        ];
        throw new AppError(
          422,
          "ALLERGEN_CONFLICT",
          `"${item.dish.name}" (${item.dish.id}) conflicts with your allergen exclusions: ${matched.join(", ")}.`
        );
      }
      if (allergenCheck.uncertain) {
        warnings.push(
          `Allergen data for "${item.dish.name}" (${item.dish.id}) is empty in the catalog; confirm safety if you have severe allergies.`
        );
      }
    }

    return warnings;
  }

  /**
   * Creates a separate OrderPreview record without placing an order.
   * Performs every pricing, availability, ETA, dietary, and allergen check server-side.
   */
  async createPreview(user: User, input: OrderPreviewRequest) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          include: { dish: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!cart || !cart.restaurant || cart.items.length === 0) {
      throw new AppError(409, "CART_EMPTY", "Your cart is empty. Add dishes before previewing an order.");
    }

    // 1. Check restaurant availability (is_open + overnight open_hours)
    assertRestaurantAcceptingOrders(cart.restaurant, this.env.enforceOpenHours);

    // 2. Re-validate all items against user's diet & conservative allergen rules
    const warnings = this.validateCartItemsSafety(cart.items, user);

    // 3. Calculate authoritative server-side pricing
    const snapshotItems = cart.items.map((item) => ({
      dishId: item.dish.id,
      dishName: item.dish.name,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      prepMinutes: item.dish.prepMinutes,
      lineTotal: item.dish.price * item.quantity,
    }));
    const subtotal = snapshotItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const pricing = calculatePricing(subtotal, this.env);

    // 4. Budget / maxTotal checks
    if (input.maxTotal !== undefined && pricing.total > input.maxTotal) {
      throw new AppError(
        409,
        "BUDGET_EXCEEDED",
        `Order total (₹${pricing.total}) exceeds your limit of ₹${input.maxTotal}.`,
        { total: pricing.total, maxTotal: input.maxTotal }
      );
    }
    if (user.budget !== null && pricing.total > user.budget) {
      warnings.push(
        `Order total (₹${pricing.total}) exceeds your saved profile budget of ₹${user.budget}.`
      );
    }

    // 5. Real ETA calculation ONLY when delivery coordinates are available (never invented)
    const deliveryLat = input.deliveryLat ?? user.lat ?? undefined;
    const deliveryLng = input.deliveryLng ?? user.lng ?? undefined;
    const maxPrepMinutes = Math.max(...cart.items.map((i) => i.dish.prepMinutes));

    if (input.maxEtaMinutes !== undefined && (deliveryLat === undefined || deliveryLng === undefined)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Delivery coordinates (deliveryLat, deliveryLng) are required to validate maxEtaMinutes. Twiggy Genie never guesses delivery times."
      );
    }

    const eta =
      deliveryLat !== undefined && deliveryLng !== undefined
        ? calculateDeliveryEta(
            maxPrepMinutes,
            { lat: cart.restaurant.lat, lng: cart.restaurant.lng },
            { lat: deliveryLat, lng: deliveryLng }
          )
        : null;

    if (input.maxEtaMinutes !== undefined && eta && eta.totalEtaMinutes > input.maxEtaMinutes) {
      throw new AppError(
        409,
        "ETA_EXCEEDED",
        `Estimated delivery time (${eta.totalEtaMinutes} min) exceeds your requested limit (${input.maxEtaMinutes} min).`,
        { eta, maxEtaMinutes: input.maxEtaMinutes }
      );
    }

    const requiresHighValueConfirm = pricing.total > HIGH_VALUE_ORDER_THRESHOLD_INR;
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MINUTES * 60 * 1000);

    const snapshot = {
      restaurantId: cart.restaurant.id,
      restaurantName: cart.restaurant.name,
      items: snapshotItems,
      pricing,
      eta,
    };

    const preview = await this.prisma.orderPreview.create({
      data: {
        userId: user.id,
        cartVersion: cart.version,
        subtotal: pricing.subtotal,
        total: pricing.total,
        etaMinutes: eta?.totalEtaMinutes ?? null,
        deliveryAddress: input.deliveryAddress,
        deliveryLat: deliveryLat ?? null,
        deliveryLng: deliveryLng ?? null,
        requiresHighValueConfirm,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
    });

    return {
      previewId: preview.id,
      restaurant: serializeRestaurant(cart.restaurant, this.env),
      items: snapshotItems,
      pricing,
      eta,
      etaNote: eta
        ? `Estimated from ${maxPrepMinutes} min max prep + ${eta.travelMinutes} min travel (${eta.distanceKm} km).`
        : "Provide deliveryLat and deliveryLng to calculate travel-time ETA.",
      deliveryAddress: preview.deliveryAddress,
      requiresConfirmation: true,
      requiresHighValueConfirm,
      ...(requiresHighValueConfirm
        ? {
            highValueWarning: `This order exceeds ₹${HIGH_VALUE_ORDER_THRESHOLD_INR}. Explicit second confirmation (highValueConfirmed: true) is required to place it.`,
          }
        : {}),
      warnings,
      expiresAt: preview.expiresAt,
    };
  }

  /**
   * Places a confirmed order strictly from an active, non-stale OrderPreview.
   * Enforces explicit confirmation, high-value (> ₹2,000) reconfirmation,
   * restaurant availability, and live server-side pricing inside a DB transaction.
   */
  async placeOrder(user: User, input: PlaceOrderRequest) {
    const preview = await this.prisma.orderPreview.findUnique({
      where: { id: input.previewId },
    });
    if (!preview || preview.userId !== user.id) {
      throw new AppError(404, "NOT_FOUND", "Order preview not found");
    }
    if (preview.consumedAt) {
      throw new AppError(409, "PREVIEW_CONSUMED", "This order preview has already been used.");
    }
    if (preview.expiresAt.getTime() <= Date.now()) {
      throw new AppError(409, "PREVIEW_EXPIRED", "Order preview has expired. Please preview your order again.");
    }

    const cart = await this.prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          include: { dish: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!cart || !cart.restaurant || cart.items.length === 0) {
      throw new AppError(409, "CART_EMPTY", "Your cart is empty.");
    }
    if (cart.version !== preview.cartVersion) {
      throw new AppError(
        409,
        "STALE_CART_PREVIEW",
        "Your cart changed after the preview was created. Please preview your order again before confirming."
      );
    }

    // Re-check restaurant availability and safety at exact placement time
    assertRestaurantAcceptingOrders(cart.restaurant, this.env.enforceOpenHours);
    this.validateCartItemsSafety(cart.items, user);

    // Recompute authoritative pricing from live DB dish rows
    const orderItemsData = cart.items.map((item) => ({
      dishId: item.dish.id,
      dishName: item.dish.name,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      lineTotal: item.dish.price * item.quantity,
    }));
    const subtotal = orderItemsData.reduce((sum, i) => sum + i.lineTotal, 0);
    const pricing = calculatePricing(subtotal, this.env);

    // Mandatory second confirmation above INR 2,000
    const requiresHighValueConfirm = pricing.total > HIGH_VALUE_ORDER_THRESHOLD_INR;
    if (requiresHighValueConfirm && !input.highValueConfirmed) {
      throw new AppError(
        409,
        "HIGH_VALUE_RECONFIRM_REQUIRED",
        `Order total is ₹${pricing.total}, which exceeds ₹${HIGH_VALUE_ORDER_THRESHOLD_INR}. Explicit reconfirmation (highValueConfirmed: true) is required.`,
        { total: pricing.total, threshold: HIGH_VALUE_ORDER_THRESHOLD_INR }
      );
    }

    const restaurant = cart.restaurant;
    const created = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          userId: user.id,
          restaurantId: restaurant.id,
          status: "PLACED",
          subtotal: pricing.subtotal,
          total: pricing.total,
          etaMinutes: preview.etaMinutes,
          deliveryAddress: preview.deliveryAddress,
          deliveryLat: preview.deliveryLat,
          deliveryLng: preview.deliveryLng,
          items: { create: orderItemsData },
          statusHistory: {
            create: {
              status: "PLACED",
              note: "Order placed after explicit user confirmation",
            },
          },
        },
        include: {
          restaurant: true,
          items: true,
          statusHistory: { orderBy: { createdAt: "asc" } },
        },
      });

      await tx.orderPreview.update({
        where: { id: preview.id },
        data: { consumedAt: new Date() },
      });

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: null,
          version: { increment: 1 },
        },
      });

      return order;
    });

    return this.formatOrder(created);
  }

  private formatOrder(order: {
    id: string;
    userId: string;
    restaurantId: string;
    status: OrderStatus;
    subtotal: number;
    total: number;
    etaMinutes: number | null;
    deliveryAddress: string;
    deliveryLat: number | null;
    deliveryLng: number | null;
    placedAt: Date;
    cancelledAt: Date | null;
    updatedAt: Date;
    restaurant: {
      id: string;
      name: string;
      city: string;
      cuisine: string;
      description: string;
      lat: number;
      lng: number;
      rating: number;
      openHours: string;
      isOpen: boolean;
      priceBand: number;
    };
    items: Array<{
      id: string;
      dishId: string;
      dishName: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }>;
    statusHistory: Array<{
      id: string;
      status: OrderStatus;
      note: string | null;
      createdAt: Date;
    }>;
  }) {
    const pricing = calculatePricing(order.subtotal, this.env);

    return {
      id: order.id,
      userId: order.userId,
      restaurant: serializeRestaurant(order.restaurant, this.env),
      status: order.status,
      canCancel: canCancelOrderStatus(order.status),
      nextSimulatedStatus: getNextSimulatedOrderStatus(order.status),
      pricing: {
        ...pricing,
        total: order.total,
      },
      etaMinutes: order.etaMinutes,
      deliveryAddress: order.deliveryAddress,
      items: order.items,
      statusHistory: order.statusHistory,
      placedAt: order.placedAt,
      cancelledAt: order.cancelledAt,
      updatedAt: order.updatedAt,
    };
  }

  async listOrders(user: User) {
    const orders = await this.prisma.order.findMany({
      where: { userId: user.id },
      orderBy: { placedAt: "desc" },
      include: {
        restaurant: true,
        items: true,
        statusHistory: { orderBy: { createdAt: "asc" } },
      },
    });
    return orders.map((o) => this.formatOrder(o));
  }

  async getOrderById(user: User, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        restaurant: true,
        items: true,
        statusHistory: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!order || order.userId !== user.id) {
      throw new AppError(404, "NOT_FOUND", `Order not found: ${orderId}`);
    }
    return this.formatOrder(order);
  }

  async cancelOrder(user: User, orderId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order || order.userId !== user.id) {
      throw new AppError(404, "NOT_FOUND", `Order not found: ${orderId}`);
    }
    if (!canCancelOrderStatus(order.status)) {
      throw new AppError(
        409,
        "ORDER_NOT_CANCELLABLE",
        `Order ${orderId} cannot be cancelled while in status ${order.status}. Cancellation is only allowed from PLACED or CONFIRMED.`
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.orderStatusHistory.create({
        data: {
          orderId,
          status: "CANCELLED",
          note: reason ? `Cancelled by user: ${reason}` : "Cancelled by user",
        },
      });
      return tx.order.update({
        where: { id: orderId },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
        },
        include: {
          restaurant: true,
          items: true,
          statusHistory: { orderBy: { createdAt: "asc" } },
        },
      });
    });

    return this.formatOrder(updated);
  }

  async simulateNextStatus(user: User, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (!order || order.userId !== user.id) {
      throw new AppError(404, "NOT_FOUND", `Order not found: ${orderId}`);
    }

    const nextStatus = getNextSimulatedOrderStatus(order.status);
    if (!nextStatus) {
      throw new AppError(
        409,
        "INVALID_ORDER_TRANSITION",
        `Order ${orderId} is already in terminal status ${order.status} and cannot advance further.`
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.orderStatusHistory.create({
        data: {
          orderId,
          status: nextStatus,
          note: `Simulated progression from ${order.status} to ${nextStatus}`,
        },
      });
      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        include: {
          restaurant: true,
          items: true,
          statusHistory: { orderBy: { createdAt: "asc" } },
        },
      });
    });

    return this.formatOrder(updated);
  }

  /**
   * Safely rebuilds the authenticated user's cart from a previous order:
   * - Verifies order ownership
   * - Re-checks restaurant availability, current dish existence, current DB price,
   *   current dietary restrictions, and current conservative allergen rules
   * - Skips incompatible/unavailable dishes without substituting them
   * - NEVER places an order automatically (user must review cart, preview, and confirm)
   */
  async reorderToCart(user: User, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        restaurant: true,
        items: true,
      },
    });
    if (!order || order.userId !== user.id) {
      throw new AppError(404, "NOT_FOUND", `Order not found: ${orderId}`);
    }

    assertRestaurantAcceptingOrders(order.restaurant, this.env.enforceOpenHours);

    const userDiet = asDietProfile(user.diet);
    const userAllergens = user.allergens ?? [];
    const eligibleItems: Array<{ dishId: string; quantity: number }> = [];
    const skippedItems: Array<{ dishId: string; dishName: string; reason: string }> = [];

    for (const item of order.items) {
      const currentDish = await this.prisma.dish.findUnique({
        where: { id: item.dishId },
      });
      if (!currentDish || currentDish.restaurantId !== order.restaurantId) {
        skippedItems.push({
          dishId: item.dishId,
          dishName: item.dishName,
          reason: "Dish is no longer available on the current menu.",
        });
        continue;
      }

      if (userDiet && !isDishCompatibleWithDiet(currentDish, userDiet)) {
        skippedItems.push({
          dishId: currentDish.id,
          dishName: currentDish.name,
          reason: `Incompatible with your current dietary preference (${userDiet}).`,
        });
        continue;
      }

      const allergenCheck = checkDishAllergens(currentDish, userAllergens);
      if (!allergenCheck.safe) {
        const matched = [
          ...allergenCheck.matchedExplicit,
          ...allergenCheck.matchedConservativeByName.map((a) => `${a} (conservative name check)`),
        ];
        skippedItems.push({
          dishId: currentDish.id,
          dishName: currentDish.name,
          reason: `Conflicts with your current allergen exclusions: ${matched.join(", ")}.`,
        });
        continue;
      }

      eligibleItems.push({
        dishId: currentDish.id,
        quantity: Math.min(50, Math.max(1, item.quantity)),
      });
    }

    if (eligibleItems.length === 0) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "None of the dishes from this order are currently eligible for reorder under your profile and menu availability.",
        { skippedItems }
      );
    }

    await this.prisma.$transaction(async (tx) => {
      let cart = await tx.cart.findUnique({ where: { userId: user.id } });
      if (!cart) {
        cart = await tx.cart.create({ data: { userId: user.id } });
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      for (const entry of eligibleItems) {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            dishId: entry.dishId,
            quantity: entry.quantity,
          },
        });
      }

      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: order.restaurantId,
          version: { increment: 1 },
        },
      });
    });

    const cart = await new CartService(this.prisma, this.env).getOrCreateCart(user);
    return {
      cart,
      skippedItems,
      addedCount: eligibleItems.length,
      orderPlaced: false,
    };
  }
}

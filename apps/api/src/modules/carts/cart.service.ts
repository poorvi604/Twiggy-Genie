import type { PrismaClient, User } from "@prisma/client";
import {
  calculateDeliveryEta,
  checkDishAllergens,
  isDishCompatibleWithDiet,
  normalizeAllergens,
  type AddCartItemInput,
  type DietProfile,
} from "@twiggy/shared";
import type { AppEnv } from "../../config/env.js";
import { assertRestaurantAcceptingOrders } from "../../lib/availability.js";
import { AppError } from "../../lib/errors.js";
import { calculatePricing } from "../../lib/pricing.js";
import { serializeRestaurant } from "../restaurants/restaurant.service.js";

function asDietProfile(diet: string | null | undefined): DietProfile | undefined {
  if (diet === "veg" || diet === "egg" || diet === "nonveg" || diet === "jain") {
    return diet;
  }
  return undefined;
}

export class CartService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: AppEnv
  ) {}

  async getOrCreateCart(user: User) {
    let cart = await this.prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          include: { dish: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!cart) {
      cart = await this.prisma.cart.create({
        data: { userId: user.id },
        include: {
          restaurant: true,
          items: {
            include: { dish: true },
            orderBy: { createdAt: "asc" },
          },
        },
      });
    }

    return this.formatCart(cart, user);
  }

  private formatCart(
    cart: {
      id: string;
      userId: string;
      restaurantId: string | null;
      version: number;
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
      } | null;
      items: Array<{
        id: string;
        dishId: string;
        quantity: number;
        dish: {
          id: string;
          restaurantId: string;
          name: string;
          vegType: "veg" | "egg" | "nonveg";
          jainFriendly: boolean;
          spiceLevel: number;
          allergens: string[];
          price: number;
          prepMinutes: number;
          rating: number;
        };
      }>;
    },
    user: User
  ) {
    const excludedAllergens = normalizeAllergens(user.allergens ?? []);
    const warnings: string[] = [];
    if (user.allergiesUnknown && cart.items.length > 0) {
      warnings.push(
        "Allergy preferences have not been provided (UNKNOWN). Do not assume dishes are allergen-free; verify ingredients before ordering."
      );
    }

    // Authoritative server-side subtotal computed exclusively from DB dish prices
    const items = cart.items.map((item) => {
      const lineTotal = item.dish.price * item.quantity;
      const allergenCheck = checkDishAllergens(item.dish, excludedAllergens);
      if (allergenCheck.uncertain) {
        warnings.push(
          `Allergen data for "${item.dish.name}" (${item.dish.id}) is empty in the catalog; please double-check if you have severe allergies.`
        );
      }

      return {
        id: item.id,
        dishId: item.dish.id,
        name: item.dish.name,
        vegType: item.dish.vegType,
        jainFriendly: item.dish.jainFriendly,
        spiceLevel: item.dish.spiceLevel,
        allergens: item.dish.allergens,
        unitPrice: item.dish.price,
        prepMinutes: item.dish.prepMinutes,
        quantity: item.quantity,
        lineTotal,
        allergenCheck,
      };
    });

    const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
    const pricing = calculatePricing(subtotal, this.env);

    const maxPrepMinutes = items.length > 0 ? Math.max(...items.map((i) => i.prepMinutes)) : null;
    const eta =
      cart.restaurant && maxPrepMinutes !== null && user.lat !== null && user.lng !== null
        ? calculateDeliveryEta(
            maxPrepMinutes,
            { lat: cart.restaurant.lat, lng: cart.restaurant.lng },
            { lat: user.lat, lng: user.lng }
          )
        : null;

    return {
      id: cart.id,
      userId: cart.userId,
      version: cart.version,
      restaurant: cart.restaurant ? serializeRestaurant(cart.restaurant, this.env) : null,
      items,
      itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
      pricing,
      eta,
      allergiesUnknown: user.allergiesUnknown,
      warnings,
      updatedAt: cart.updatedAt,
    };
  }

  private assertDishSafeForUser(
    dish: {
      id: string;
      name: string;
      vegType: "veg" | "egg" | "nonveg";
      jainFriendly: boolean;
      allergens: string[];
    },
    restaurant: {
      id: string;
      name: string;
      isOpen: boolean;
      openHours: string;
    },
    user: User
  ) {
    // 1. Restaurant availability gate (blocks is_open=false and closed open_hours)
    assertRestaurantAcceptingOrders(restaurant, this.env.enforceOpenHours);

    // 2. Backend dietary restriction enforcement
    const userDiet = asDietProfile(user.diet);
    if (userDiet && !isDishCompatibleWithDiet(dish, userDiet)) {
      throw new AppError(
        422,
        "DIET_CONFLICT",
        `"${dish.name}" (${dish.id}) is incompatible with your dietary profile (${userDiet}).`,
        { dishId: dish.id, vegType: dish.vegType, jainFriendly: dish.jainFriendly, userDiet }
      );
    }

    // 3. Backend conservative allergen enforcement (tags + name patterns like "fish")
    const allergenCheck = checkDishAllergens(dish, user.allergens ?? []);
    if (!allergenCheck.safe) {
      const matched = [
        ...allergenCheck.matchedExplicit,
        ...allergenCheck.matchedConservativeByName.map((a) => `${a} (conservative name check)`),
      ];
      throw new AppError(
        422,
        "ALLERGEN_CONFLICT",
        `"${dish.name}" (${dish.id}) conflicts with your allergen exclusions: ${matched.join(", ")}.`,
        { dishId: dish.id, allergenCheck }
      );
    }
  }

  async addItem(user: User, input: AddCartItemInput) {
    const dish = await this.prisma.dish.findUnique({
      where: { id: input.dishId },
      include: { restaurant: true },
    });
    if (!dish) {
      throw new AppError(404, "NOT_FOUND", `Dish not found: ${input.dishId}`);
    }

    this.assertDishSafeForUser(dish, dish.restaurant, user);

    // 4. Load or create user's cart
    const existingCart = await this.prisma.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    const cart =
      existingCart ??
      (await this.prisma.cart.create({
        data: { userId: user.id },
        include: { items: true },
      }));

    // 5. Enforce single-restaurant cart rule
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && cart.items.length > 0) {
      throw new AppError(
        409,
        "DIFFERENT_RESTAURANT",
        `Your cart already contains items from restaurant ${cart.restaurantId}. Clear your cart before adding dishes from ${dish.restaurantId}.`,
        { currentRestaurantId: cart.restaurantId, requestedRestaurantId: dish.restaurantId }
      );
    }

    // 6. Add/increment item and bump cart version atomically
    await this.prisma.$transaction(async (tx) => {
      const existingItem = await tx.cartItem.findUnique({
        where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
      });

      if (existingItem) {
        const nextQty = existingItem.quantity + input.quantity;
        if (nextQty > 50) {
          throw new AppError(400, "VALIDATION_ERROR", "Maximum quantity per dish is 50");
        }
        await tx.cartItem.update({
          where: { id: existingItem.id },
          data: { quantity: nextQty },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            dishId: dish.id,
            quantity: input.quantity,
          },
        });
      }

      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: dish.restaurantId,
          version: { increment: 1 },
        },
      });
    });

    return this.getOrCreateCart(user);
  }

  async updateItemQuantity(user: User, dishId: string, quantity: number) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: { include: { dish: true } },
      },
    });
    if (!cart) {
      throw new AppError(404, "NOT_FOUND", `Dish ${dishId} is not in your cart`);
    }

    const existingItem = cart.items.find((i) => i.dishId === dishId);
    if (!existingItem) {
      throw new AppError(404, "NOT_FOUND", `Dish ${dishId} is not in your cart`);
    }

    // Always allow quantity=0 removal; revalidate safety & availability when quantity > 0.
    if (quantity > 0 && cart.restaurant) {
      this.assertDishSafeForUser(existingItem.dish, cart.restaurant, user);
    }

    await this.prisma.$transaction(async (tx) => {
      if (quantity === 0) {
        await tx.cartItem.delete({ where: { id: existingItem.id } });
        const remainingCount = await tx.cartItem.count({ where: { cartId: cart.id } });
        await tx.cart.update({
          where: { id: cart.id },
          data: {
            ...(remainingCount === 0 ? { restaurantId: null } : {}),
            version: { increment: 1 },
          },
        });
      } else {
        await tx.cartItem.update({
          where: { id: existingItem.id },
          data: { quantity },
        });
        await tx.cart.update({
          where: { id: cart.id },
          data: { version: { increment: 1 } },
        });
      }
    });

    return this.getOrCreateCart(user);
  }

  async removeItem(user: User, dishId: string) {
    return this.updateItemQuantity(user, dishId, 0);
  }

  async clearCart(user: User) {
    const cart = await this.prisma.cart.findUnique({ where: { userId: user.id } });
    if (!cart) {
      return this.getOrCreateCart(user);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: null,
          version: { increment: 1 },
        },
      });
    });

    return this.getOrCreateCart(user);
  }
}

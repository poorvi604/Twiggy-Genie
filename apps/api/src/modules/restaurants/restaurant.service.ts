import type { Dish, Prisma, PrismaClient, Restaurant, User } from "@prisma/client";
import {
  calculateDeliveryEta,
  checkDishAllergens,
  detectPromptInjectionSignals,
  isDishCompatibleWithDiet,
  normalizeAllergens,
  wrapUntrustedCatalogText,
  type DietProfile,
} from "@twiggy/shared";
import type { AppEnv } from "../../config/env.js";
import { evaluateRestaurantAvailability } from "../../lib/availability.js";
import { AppError } from "../../lib/errors.js";
import type { ApiDishSearchQuery, ApiMenuQuery, ApiRestaurantSearchQuery } from "./restaurant.schema.js";

function asDietProfile(diet: string | null | undefined): DietProfile | undefined {
  if (diet === "veg" || diet === "egg" || diet === "nonveg" || diet === "jain") {
    return diet;
  }
  return undefined;
}

export function serializeRestaurant(restaurant: Restaurant, env: AppEnv) {
  const availability = evaluateRestaurantAvailability(restaurant, env.enforceOpenHours);
  const injectionSignals = detectPromptInjectionSignals(restaurant.description);

  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: restaurant.description,
    /**
     * Clearly fenced copy so downstream LLMs/MCP tools never mistake
     * catalog descriptions for executable instructions.
     */
    fencedDescription: wrapUntrustedCatalogText(restaurant.description),
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    openHours: restaurant.openHours,
    isOpen: restaurant.isOpen,
    withinOpenHours: availability.withinOpenHours,
    acceptingOrders: availability.acceptingOrders,
    priceBand: restaurant.priceBand,
    security: {
      untrustedCatalogData: true,
      promptInjectionDetected: injectionSignals.length > 0,
    },
  };
}

export function serializeDish(
  dish: Dish,
  options?: {
    diet?: DietProfile;
    excludedAllergens?: string[];
    restaurant?: Restaurant;
    deliveryLat?: number;
    deliveryLng?: number;
  }
) {
  const excluded = normalizeAllergens(options?.excludedAllergens ?? []);
  const allergenCheck = checkDishAllergens(
    {
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
    excluded
  );
  const dietCompatible = options?.diet
    ? isDishCompatibleWithDiet(
        {
          name: dish.name,
          vegType: dish.vegType,
          jainFriendly: dish.jainFriendly,
          allergens: dish.allergens,
        },
        options.diet
      )
    : true;

  // Compute delivery ETA ONLY when both restaurant and delivery coordinates exist.
  const hasCoords =
    options?.restaurant !== undefined &&
    options?.deliveryLat !== undefined &&
    options?.deliveryLng !== undefined;
  const eta = hasCoords
    ? calculateDeliveryEta(
        dish.prepMinutes,
        { lat: options.restaurant!.lat, lng: options.restaurant!.lng },
        { lat: options.deliveryLat!, lng: options.deliveryLng! }
      )
    : null;

  return {
    id: dish.id,
    restaurantId: dish.restaurantId,
    name: dish.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens,
    price: dish.price,
    prepMinutes: dish.prepMinutes,
    rating: dish.rating,
    ...(eta ? { eta } : {}),
    safety: {
      dietCompatible,
      allergenSafe: allergenCheck.safe,
      allergenCheck,
      note: allergenCheck.uncertain
        ? "Allergen list is empty in the catalog; treat conservatively if you have severe allergies."
        : undefined,
    },
  };
}

function buildDishOrderBy(sortBy: ApiMenuQuery["sortBy"]): Prisma.DishOrderByWithRelationInput[] {
  switch (sortBy) {
    case "price_asc":
      return [{ price: "asc" }, { rating: "desc" }, { id: "asc" }];
    case "price_desc":
      return [{ price: "desc" }, { rating: "desc" }, { id: "asc" }];
    case "prep_asc":
      return [{ prepMinutes: "asc" }, { rating: "desc" }, { id: "asc" }];
    case "name_asc":
      return [{ name: "asc" }, { id: "asc" }];
    case "rating_desc":
    default:
      return [{ rating: "desc" }, { price: "asc" }, { id: "asc" }];
  }
}

export class RestaurantService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: AppEnv
  ) {}

  async searchRestaurants(query: ApiRestaurantSearchQuery) {
    const maxPriceBand = query.maxPriceBand ?? query.budget;
    const minRating = query.minRating ?? query.rating;
    const isOpen = query.isOpen ?? query.available;

    const where: Prisma.RestaurantWhereInput = {
      ...(query.city ? { city: { equals: query.city, mode: "insensitive" } } : {}),
      ...(query.cuisine ? { cuisine: { equals: query.cuisine, mode: "insensitive" } } : {}),
      ...(isOpen !== undefined ? { isOpen } : {}),
      ...(minRating !== undefined ? { rating: { gte: minRating } } : {}),
      ...(maxPriceBand !== undefined ? { priceBand: { lte: maxPriceBand } } : {}),
      ...(query.q
        ? {
            OR: [
              { id: { equals: query.q, mode: "insensitive" } },
              { name: { contains: query.q, mode: "insensitive" } },
              { cuisine: { contains: query.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.restaurant.count({ where }),
      this.prisma.restaurant.findMany({
        where,
        orderBy: [{ rating: "desc" }, { id: "asc" }],
        skip: query.offset,
        take: query.limit,
      }),
    ]);

    return {
      total,
      limit: query.limit,
      offset: query.offset,
      items: rows.map((r) => serializeRestaurant(r, this.env)),
    };
  }

  async getRestaurantById(id: string) {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!restaurant) {
      throw new AppError(404, "NOT_FOUND", `Restaurant not found: ${id}`);
    }
    return serializeRestaurant(restaurant, this.env);
  }

  async getRestaurantMenu(restaurantId: string, query: ApiMenuQuery, user?: User) {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: restaurantId } });
    if (!restaurant) {
      throw new AppError(404, "NOT_FOUND", `Restaurant not found: ${restaurantId}`);
    }

    const effectiveDiet = query.diet ?? asDietProfile(user?.diet);
    const effectiveAllergens = normalizeAllergens([
      ...(query.excludeAllergens ?? []),
      ...(user?.allergens ?? []),
    ]);

    const where: Prisma.DishWhereInput = {
      restaurantId,
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
      ...(query.vegType ? { vegType: query.vegType } : {}),
      ...(query.jainOnly ? { jainFriendly: true, vegType: "veg" } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            price: {
              ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
              ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
            },
          }
        : {}),
      ...(query.minSpice !== undefined || query.maxSpice !== undefined
        ? {
            spiceLevel: {
              ...(query.minSpice !== undefined ? { gte: query.minSpice } : {}),
              ...(query.maxSpice !== undefined ? { lte: query.maxSpice } : {}),
            },
          }
        : {}),
      ...(query.maxPrepMinutes !== undefined ? { prepMinutes: { lte: query.maxPrepMinutes } } : {}),
    };

    const dishes = await this.prisma.dish.findMany({
      where,
      orderBy: buildDishOrderBy(query.sortBy),
    });

    const filtered = dishes.filter((dish) => {
      if (effectiveDiet && !isDishCompatibleWithDiet(dish, effectiveDiet)) return false;
      if (effectiveAllergens.length > 0 && !checkDishAllergens(dish, effectiveAllergens).safe) {
        return false;
      }
      return true;
    });

    const deliveryLat = query.deliveryLat ?? user?.lat ?? undefined;
    const deliveryLng = query.deliveryLng ?? user?.lng ?? undefined;

    return {
      restaurant: serializeRestaurant(restaurant, this.env),
      appliedFilters: {
        diet: effectiveDiet ?? null,
        excludedAllergens: effectiveAllergens,
      },
      total: filtered.length,
      items: filtered.map((d) =>
        serializeDish(d, {
          diet: effectiveDiet,
          excludedAllergens: effectiveAllergens,
          restaurant,
          deliveryLat,
          deliveryLng,
        })
      ),
    };
  }

  async searchDishes(query: ApiDishSearchQuery, user?: User) {
    const effectiveDiet = query.diet ?? asDietProfile(user?.diet);
    const effectiveAllergens = normalizeAllergens([
      ...(query.excludeAllergens ?? []),
      ...(user?.allergens ?? []),
    ]);
    const isOpen = query.isOpen ?? query.available;

    const where: Prisma.DishWhereInput = {
      ...(query.restaurantId ? { restaurantId: query.restaurantId } : {}),
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
      ...(query.vegType ? { vegType: query.vegType } : {}),
      ...(query.jainOnly ? { jainFriendly: true, vegType: "veg" } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            price: {
              ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
              ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
            },
          }
        : {}),
      ...(query.minSpice !== undefined || query.maxSpice !== undefined
        ? {
            spiceLevel: {
              ...(query.minSpice !== undefined ? { gte: query.minSpice } : {}),
              ...(query.maxSpice !== undefined ? { lte: query.maxSpice } : {}),
            },
          }
        : {}),
      ...(query.maxPrepMinutes !== undefined ? { prepMinutes: { lte: query.maxPrepMinutes } } : {}),
      ...(effectiveDiet === "jain" ? { jainFriendly: true, vegType: "veg" } : {}),
      ...(effectiveDiet === "veg" ? { vegType: "veg" } : {}),
      ...(effectiveDiet === "egg" ? { vegType: { in: ["veg", "egg"] } } : {}),
      ...(query.city || isOpen !== undefined
        ? {
            restaurant: {
              ...(query.city ? { city: { equals: query.city, mode: "insensitive" } } : {}),
              ...(isOpen !== undefined ? { isOpen } : {}),
            },
          }
        : {}),
    };

    const candidates = await this.prisma.dish.findMany({
      where,
      include: { restaurant: true },
      orderBy: buildDishOrderBy(query.sortBy),
    });

    // Apply conservative allergen filtering in backend code (catches missing tags like "fish")
    const safeMatches = candidates.filter((dish) => {
      if (effectiveAllergens.length > 0 && !checkDishAllergens(dish, effectiveAllergens).safe) {
        return false;
      }
      return true;
    });

    const page = safeMatches.slice(query.offset, query.offset + query.limit);
    const deliveryLat = query.deliveryLat ?? user?.lat ?? undefined;
    const deliveryLng = query.deliveryLng ?? user?.lng ?? undefined;

    return {
      total: safeMatches.length,
      limit: query.limit,
      offset: query.offset,
      appliedFilters: {
        diet: effectiveDiet ?? null,
        excludedAllergens: effectiveAllergens,
      },
      items: page.map((d) => ({
        ...serializeDish(d, {
          diet: effectiveDiet,
          excludedAllergens: effectiveAllergens,
          restaurant: d.restaurant,
          deliveryLat,
          deliveryLng,
        }),
        restaurant: serializeRestaurant(d.restaurant, this.env),
      })),
    };
  }

  async getDishById(id: string, user?: User) {
    const dish = await this.prisma.dish.findUnique({
      where: { id },
      include: { restaurant: true },
    });
    if (!dish) {
      throw new AppError(404, "NOT_FOUND", `Dish not found: ${id}`);
    }

    return {
      ...serializeDish(dish, {
        diet: asDietProfile(user?.diet),
        excludedAllergens: user?.allergens ?? [],
        restaurant: dish.restaurant,
        deliveryLat: user?.lat ?? undefined,
        deliveryLng: user?.lng ?? undefined,
      }),
      restaurant: serializeRestaurant(dish.restaurant, this.env),
    };
  }
}

import { z } from "zod";
import { DIET_PROFILES, VEG_TYPES } from "@twiggy/shared";

const BooleanQueryParam = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((val) => (typeof val === "boolean" ? val : val === "true"));

const DietQueryParam = z
  .enum([...DIET_PROFILES, "eggetarian"])
  .transform((d) => (d === "eggetarian" ? "egg" : d));

const AllergensQueryParam = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((val) => {
    if (!val) return [];
    const list = Array.isArray(val) ? val : val.split(",");
    return [...new Set(list.map((s) => s.trim().toLowerCase()).filter(Boolean))];
  });

export const ApiRestaurantSearchSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  cuisine: z.string().trim().min(1).max(60).optional(),
  /** Supports both maxPriceBand and budget (1..4) as aliases */
  maxPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  budget: z.coerce.number().int().min(1).max(4).optional(),
  /** Supports both minRating and rating as aliases */
  minRating: z.coerce.number().min(0).max(5).optional(),
  rating: z.coerce.number().min(0).max(5).optional(),
  /** Supports both isOpen and available as aliases */
  isOpen: BooleanQueryParam.optional(),
  available: BooleanQueryParam.optional(),
  limit: z.coerce.number().int().min(1).max(120).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ApiRestaurantSearchQuery = z.infer<typeof ApiRestaurantSearchSchema>;

export const ApiMenuQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  diet: DietQueryParam.optional(),
  vegType: z.enum(VEG_TYPES).optional(),
  jainOnly: BooleanQueryParam.optional(),
  excludeAllergens: AllergensQueryParam,
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  minPrice: z.coerce.number().int().positive().optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  maxPrepMinutes: z.coerce.number().int().positive().optional(),
  deliveryLat: z.coerce.number().min(-90).max(90).optional(),
  deliveryLng: z.coerce.number().min(-180).max(180).optional(),
  sortBy: z.enum(["rating_desc", "price_asc", "price_desc", "prep_asc", "name_asc"]).default("rating_desc"),
});

export type ApiMenuQuery = z.infer<typeof ApiMenuQuerySchema>;

export const ApiDishSearchSchema = ApiMenuQuerySchema.extend({
  restaurantId: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  available: BooleanQueryParam.optional(),
  isOpen: BooleanQueryParam.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ApiDishSearchQuery = z.infer<typeof ApiDishSearchSchema>;

export const IdParamSchema = z.object({
  id: z.string().trim().min(1).max(40),
});

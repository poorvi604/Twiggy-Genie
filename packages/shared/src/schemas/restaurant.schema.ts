import { z } from "zod";
import { DIET_PROFILES, VEG_TYPES } from "../constants/diet.js";

/**
 * Exact ID formats from the Twiggy Genie v1 dataset (e.g., R001, D0001).
 */
export const RestaurantIdSchema = z.string().regex(/^R\d{3,}$/, "Invalid restaurant ID format");
export const DishIdSchema = z.string().regex(/^D\d{4,}$/, "Invalid dish ID format");

/**
 * Matches HH:MM-HH:MM (supports overnight windows like 18:00-02:00).
 */
export const OpenHoursSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, "open_hours must be HH:MM-HH:MM");

/**
 * Exact schema for rows in data/restaurants.json.
 * No extra fields are invented.
 */
export const RestaurantDatasetSchema = z.object({
  id: RestaurantIdSchema,
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: OpenHoursSchema,
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export type RestaurantDatasetRecord = z.infer<typeof RestaurantDatasetSchema>;

/**
 * Exact schema for rows in data/dishes.json.
 * NOTE: spice_level intentionally allows 0..5 (430 dataset rows have 0).
 * NOTE: empty allergens arrays [] are preserved as [].
 */
export const DishDatasetSchema = z.object({
  id: DishIdSchema,
  restaurant_id: RestaurantIdSchema,
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string().min(1)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export type DishDatasetRecord = z.infer<typeof DishDatasetSchema>;

const BooleanQueryParam = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((val) => (typeof val === "boolean" ? val : val === "true"));

export const RestaurantQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  cuisine: z.string().trim().min(1).max(60).optional(),
  isOpen: BooleanQueryParam.optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  limit: z.coerce.number().int().min(1).max(120).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type RestaurantQuery = z.infer<typeof RestaurantQuerySchema>;

export const MenuQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  diet: z.enum(DIET_PROFILES).optional(),
  vegType: z.enum(VEG_TYPES).optional(),
  jainOnly: BooleanQueryParam.optional(),
  excludeAllergens: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val) => {
      if (!val) return [];
      const list = Array.isArray(val) ? val : val.split(",");
      return [...new Set(list.map((s) => s.trim().toLowerCase()).filter(Boolean))];
    }),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  maxPrepMinutes: z.coerce.number().int().positive().optional(),
  sortBy: z.enum(["rating_desc", "price_asc", "price_desc", "prep_asc", "name_asc"]).default("rating_desc"),
});

export type MenuQuery = z.infer<typeof MenuQuerySchema>;

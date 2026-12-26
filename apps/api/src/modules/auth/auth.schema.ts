import { z } from "zod";
import { normalizeAllergens, type DietProfile } from "@twiggy/shared";

/**
 * Accepts the exact diet labels specified for /api/eval/token
 * (veg, jain, eggetarian, nonveg) as well as internal "egg".
 */
export const EvalDietInputSchema = z
  .enum(["veg", "jain", "eggetarian", "egg", "nonveg"])
  .transform((diet): DietProfile => (diet === "eggetarian" ? "egg" : diet));

export const EvalTokenRequestSchema = z.object({
  profile: z.object({
    diet: EvalDietInputSchema,
    allergens: z
      .array(z.string().trim().min(1))
      .default([])
      .transform((list) => normalizeAllergens(list)),
    city: z.string().trim().min(1).max(60).optional(),
    budget: z.number().int().positive().max(1_000_000).optional(),
    address: z.string().trim().min(5).max(300).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }),
});

export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(60).nullable().optional(),
  diet: EvalDietInputSchema.nullable().optional(),
  allergens: z
    .array(z.string().trim().min(1))
    .transform((list) => normalizeAllergens(list))
    .optional(),
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
  address: z.string().trim().min(5).max(300).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

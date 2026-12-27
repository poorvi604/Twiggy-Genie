import { z } from "zod";
import { normalizeAllergens, type DietProfile } from "@twiggy/shared";

export const SUPPORTED_CUSTOMER_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

/**
 * Normalizes phone numbers by stripping spaces, hyphens, and parentheses.
 */
export function normalizePhoneNumber(raw: string): string {
  return raw.trim().replace(/[\s()-]/g, "");
}

export const CustomerPhoneSchema = z
  .string()
  .trim()
  .transform((val) => normalizePhoneNumber(val))
  .refine((val) => /^\+?\d{10,15}$/.test(val), {
    message: "Please enter a valid 10 to 15 digit phone number.",
  });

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

export const RegisterCustomerSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  phone: CustomerPhoneSchema,
  password: z.string().min(8, "Password must be at least 8 characters.").max(100),
  address: z.string().trim().min(5, "Delivery address must be at least 5 characters.").max(300),
  city: z.enum(SUPPORTED_CUSTOMER_CITIES, {
    errorMap: () => ({
      message: `Service is currently available only in: ${SUPPORTED_CUSTOMER_CITIES.join(", ")}.`,
    }),
  }),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(120)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  diet: EvalDietInputSchema.nullable().optional(),
  allergens: z
    .array(z.string().trim().min(1))
    .transform((list) => normalizeAllergens(list))
    .optional(),
  allergiesSkipped: z.boolean().optional(),
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
});

export type RegisterCustomerInput = z.infer<typeof RegisterCustomerSchema>;

export const LoginCustomerSchema = z.object({
  identifier: z.string().trim().min(1, "Phone number or email is required.").max(120),
  password: z.string().min(1, "Password is required.").max(100),
});

export type LoginCustomerInput = z.infer<typeof LoginCustomerSchema>;

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100).optional(),
  phone: CustomerPhoneSchema.optional(),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(120)
    .optional(),
  city: z.enum(SUPPORTED_CUSTOMER_CITIES).nullable().optional(),
  diet: EvalDietInputSchema.nullable().optional(),
  allergens: z
    .array(z.string().trim().min(1))
    .transform((list) => normalizeAllergens(list))
    .optional(),
  allergiesSkipped: z.boolean().optional(),
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
  address: z.string().trim().min(5).max(300).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const AddressIdParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export const CreateAddressSchema = z.object({
  label: z.string().trim().min(1).max(40).default("Home"),
  addressLine: z.string().trim().min(5, "Address must be at least 5 characters.").max(300),
  city: z.enum(SUPPORTED_CUSTOMER_CITIES, {
    errorMap: () => ({
      message: `Service is currently available only in: ${SUPPORTED_CUSTOMER_CITIES.join(", ")}.`,
    }),
  }),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional().default(false),
});

export type CreateAddressInput = z.infer<typeof CreateAddressSchema>;

export const UpdateAddressSchema = z.object({
  label: z.string().trim().min(1).max(40).optional(),
  addressLine: z.string().trim().min(5).max(300).optional(),
  city: z.enum(SUPPORTED_CUSTOMER_CITIES).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export type UpdateAddressInput = z.infer<typeof UpdateAddressSchema>;

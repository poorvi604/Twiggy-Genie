import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required").optional(),
  DIRECT_URL: z.string().min(1).optional(),
  INTERNAL_SERVICE_KEY: z.string().min(12, "INTERNAL_SERVICE_KEY must be at least 12 characters"),
  TOKEN_SECRET: z.string().min(12).optional(),
  TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(60 * 60 * 24 * 30).default(86400),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  TAX_RATE_PERCENT: z.coerce.number().min(0).max(50).default(0),
  DELIVERY_CHARGE_INR: z.coerce.number().int().min(0).max(500).default(0),
  ENFORCE_OPEN_HOURS: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .default(true)
    .transform((v) => (typeof v === "boolean" ? v : v === "true")),
});

export type AppEnv = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  internalServiceKey: string;
  tokenSecret: string;
  tokenTtlSeconds: number;
  corsOrigins: string[];
  taxRatePercent: number;
  deliveryChargeInr: number;
  enforceOpenHours: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.parse(source);
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT ?? parsed.API_PORT,
    internalServiceKey: parsed.INTERNAL_SERVICE_KEY,
    tokenSecret: parsed.TOKEN_SECRET ?? parsed.INTERNAL_SERVICE_KEY,
    tokenTtlSeconds: parsed.TOKEN_TTL_SECONDS,
    corsOrigins: parsed.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    taxRatePercent: parsed.TAX_RATE_PERCENT,
    deliveryChargeInr: parsed.DELIVERY_CHARGE_INR,
    enforceOpenHours: parsed.ENFORCE_OPEN_HOURS,
  };
}

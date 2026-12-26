import { z } from "zod";

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).optional(),
    MCP_PORT: z.coerce.number().int().min(1).max(65535).default(3002),
    COMMERCE_API_URL: z.string().url("COMMERCE_API_URL must be a valid URL").default("http://localhost:3001"),
    TOKEN_SECRET: z.string().min(12).optional(),
    INTERNAL_SERVICE_KEY: z.string().min(12).optional(),
    ALLOWED_ORIGINS: z.string().default("http://localhost:3000"),
    COMMERCE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  })
  .refine((data) => Boolean(data.TOKEN_SECRET ?? data.INTERNAL_SERVICE_KEY), {
    message: "Either TOKEN_SECRET or INTERNAL_SERVICE_KEY (min 12 chars) must be set to verify Bearer tokens",
  });

export interface McpEnv {
  nodeEnv: "development" | "test" | "production";
  port: number;
  commerceApiUrl: string;
  tokenSecret: string;
  allowedOrigins: string[];
  commerceTimeoutMs: number;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): McpEnv {
  const parsed = EnvSchema.parse(source);
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT ?? parsed.MCP_PORT,
    commerceApiUrl: parsed.COMMERCE_API_URL.replace(/\/+$/, ""),
    tokenSecret: (parsed.TOKEN_SECRET ?? parsed.INTERNAL_SERVICE_KEY)!,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    commerceTimeoutMs: parsed.COMMERCE_TIMEOUT_MS,
  };
}

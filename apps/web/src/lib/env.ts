import { z } from "zod";

const WebEnvSchema = z.object({
  COMMERCE_API_URL: z.string().url().default("http://localhost:3001"),
  MCP_SERVER_URL: z.string().url().default("http://localhost:3002/mcp"),
  GROQ_API_KEY: z.string().optional().default(""),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export interface WebEnv {
  commerceApiUrl: string;
  mcpServerUrl: string;
  groqApiKey: string;
  groqModel: string;
  nodeEnv: "development" | "test" | "production";
}

export function getWebEnv(): WebEnv {
  const parsed = WebEnvSchema.parse(process.env);
  return {
    commerceApiUrl: parsed.COMMERCE_API_URL.replace(/\/+$/, ""),
    mcpServerUrl: parsed.MCP_SERVER_URL.replace(/\/+$/, ""),
    groqApiKey: parsed.GROQ_API_KEY,
    groqModel: parsed.GROQ_MODEL,
    nodeEnv: parsed.NODE_ENV,
  };
}

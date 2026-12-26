import { getWebEnv } from "../env";
import { GroqAiProvider } from "./groq-provider";
import type { AiProvider, AiTurnInput } from "./types";

class UnconfiguredGroqProvider implements AiProvider {
  public readonly id = "unconfigured-groq-provider";

  async runTurn(input: AiTurnInput): Promise<void> {
    input.emit({
      type: "error",
      message:
        "GROQ_API_KEY is not configured on the server. Add GROQ_API_KEY to apps/web/.env.local and restart the web server.",
    });
  }
}

/**
 * Central AI provider selector.
 * Phase 6 uses GroqAiProvider backed by GROQ_API_KEY and GROQ_MODEL on the server.
 * Never silently fakes an AI response when GROQ_API_KEY is missing.
 */
export function getAiProvider(): AiProvider {
  const { groqApiKey, groqModel } = getWebEnv();
  if (!groqApiKey.trim()) {
    return new UnconfiguredGroqProvider();
  }
  return new GroqAiProvider({
    apiKey: groqApiKey,
    model: groqModel,
  });
}

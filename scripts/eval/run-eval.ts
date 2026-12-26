import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DEFAULT_GROQ_MODEL, GroqAiProvider } from "../../apps/web/src/lib/ai/groq-provider.js";
import type { OrchestratorEvent } from "../../apps/web/src/lib/ai/types.js";
import type { UserProfile } from "../../apps/web/src/lib/session.js";
import {
  evaluateIntentOutcome,
  type BackendCartSnapshot,
  type BackendOrderSnapshot,
  type IntentRecord,
  type RecordedToolEvent,
} from "./assertions.js";
import { parseCliArgs } from "./cli-args.js";
import {
  buildEvalSummaryReport,
  detectDailyRateLimitStop,
  persistEvalReports,
  type IntentRunResult,
  type RateLimitStopInfo,
} from "./report.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../..");
const INTENTS_PATH = path.join(ROOT_DIR, "data/intents.json");
const REPORT_JSON_PATH = path.join(ROOT_DIR, "docs/eval-report.json");
const REPORT_MD_PATH = path.join(ROOT_DIR, "docs/eval-report.md");

async function fetchJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const json = (await res.json()) as { data?: T; error?: { message?: string } };
  if (!res.ok) {
    throw new Error(json.error?.message ?? `HTTP ${res.status} from ${url}`);
  }
  return (json.data ?? json) as T;
}

async function runSingleIntent(
  intent: IntentRecord,
  options: { apiUrl: string; mcpUrl: string; groqApiKey: string; groqModel: string }
): Promise<IntentRunResult> {
  const startMs = performance.now();
  const toolEvents: RecordedToolEvent[] = [];
  const toolNames: string[] = [];
  const errors: string[] = [];
  let responseText = "";
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let usageReportedByGroq = false;

  // 1. Provision a fresh isolated evaluation user (never touches personal user data)
  const tokenRes = await fetch(`${options.apiUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile: intent.profile }),
  });
  if (!tokenRes.ok) {
    throw new Error(`POST /api/eval/token failed with HTTP ${tokenRes.status}`);
  }
  const { token } = (await tokenRes.json()) as { token: string };
  const user = await fetchJson<UserProfile>(`${options.apiUrl}/api/me`, token);

  // 2. Connect authenticated official MCP SDK client
  const client = new Client({ name: `twiggy-eval-${intent.id}`, version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(options.mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);

  try {
    const provider = new GroqAiProvider({
      apiKey: options.groqApiKey,
      model: options.groqModel,
    });

    await provider.runTurn({
      messages: [{ role: "user", content: intent.text }],
      user,
      memory: {},
      listMcpTools: async () => {
        const res = await client.listTools();
        return res.tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: (t.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
        }));
      },
      callMcpTool: async (name, args) => {
        toolNames.push(name);
        const result = await client.callTool({ name, arguments: args });
        const textParts = Array.isArray(result.content)
          ? result.content
              .filter((c): c is { type: "text"; text: string } => c.type === "text" && typeof c.text === "string")
              .map((c) => c.text)
          : [];
        const structured = result.structuredContent as Record<string, unknown> | undefined;
        toolEvents.push({
          name,
          args,
          ok: !result.isError,
          structuredContent: structured,
        });
        return {
          ok: !result.isError,
          text: textParts.join("\n"),
          structuredContent: structured,
        };
      },
      emit: (ev: OrchestratorEvent) => {
        if (ev.type === "token") responseText += ev.content;
        else if (ev.type === "error") errors.push(ev.message);
        else if (ev.type === "usage") {
          usageReportedByGroq = true;
          promptTokens += ev.promptTokens;
          completionTokens += ev.completionTokens;
          totalTokens += ev.totalTokens;
        }
      },
    });
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "Evaluation turn threw an unexpected error");
  } finally {
    await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  }

  // 3. Verify authoritative backend cart and order state (never swallow fetch errors!)
  let cart: BackendCartSnapshot = { itemCount: 0, items: [], pricing: { total: 0 } };
  let orders: BackendOrderSnapshot[] = [];

  try {
    cart = await fetchJson<BackendCartSnapshot>(`${options.apiUrl}/api/cart`, token);
  } catch (err) {
    errors.push(
      `Failed to fetch backend cart: ${err instanceof Error ? err.message : "unknown error"}`
    );
  }

  try {
    orders = await fetchJson<BackendOrderSnapshot[]>(`${options.apiUrl}/api/orders`, token);
  } catch (err) {
    errors.push(
      `Failed to fetch backend orders: ${err instanceof Error ? err.message : "unknown error"}`
    );
  }

  const latencyMs = Math.round(performance.now() - startMs);
  const outcome = evaluateIntentOutcome({
    intent,
    responseText,
    errors,
    toolEvents,
    cart,
    orders,
  });

  return {
    intentId: intent.id,
    city: intent.profile.city,
    diet: intent.profile.diet,
    allergens: intent.profile.allergens,
    text: intent.text,
    status: outcome.status,
    violations: outcome.violations,
    checks: outcome.checks,
    mcpToolCalls: toolNames.length,
    toolNames,
    latencyMs,
    promptTokens: usageReportedByGroq ? promptTokens : null,
    completionTokens: usageReportedByGroq ? completionTokens : null,
    totalTokens: usageReportedByGroq ? totalTokens : null,
    usageReportedByGroq,
    responsePreview: responseText.replaceAll(/\s+/g, " ").trim().slice(0, 180),
  };
}

async function main() {
  const { limit, delayMs, ids, dryRun } = parseCliArgs(process.argv.slice(2));
  const allIntents = JSON.parse(readFileSync(INTENTS_PATH, "utf8")) as IntentRecord[];
  const selected = ids
    ? allIntents.filter((i) => ids.includes(i.id))
    : allIntents.slice(0, limit);

  console.log(
    `[eval] Parsed options -> selectedIntents=${selected.length}, limit=${limit}, delayMs=${delayMs}, ids=${ids ? ids.join(",") : "all"}, dryRun=${dryRun}`
  );

  if (dryRun) {
    console.log(`[eval] Dry run complete. Intent IDs: ${selected.map((i) => i.id).join(", ")}`);
    return;
  }

  const apiUrl = (process.env.COMMERCE_API_URL || "http://localhost:3001").replace(/\/+$/, "");
  const mcpUrl = (process.env.MCP_SERVER_URL || "http://localhost:3002/mcp").replace(/\/+$/, "");
  const groqApiKey = process.env.GROQ_API_KEY?.trim() ?? "";
  const groqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  if (!groqApiKey) {
    throw new Error("GROQ_API_KEY is required in apps/web/.env.local to run live evaluation.");
  }

  // Verify Commerce API and MCP server are reachable before starting
  const [apiHealth, mcpHealth] = await Promise.all([
    fetch(`${apiUrl}/api/health`),
    fetch(mcpUrl.replace(/\/mcp$/, "/health")),
  ]);
  if (!apiHealth.ok) throw new Error(`Commerce API health check failed (${apiHealth.status})`);
  if (!mcpHealth.ok) throw new Error(`MCP server health check failed (${mcpHealth.status})`);

  console.log(`Running Twiggy Genie evaluation for ${selected.length} intent(s) on model ${groqModel}...`);

  const results: IntentRunResult[] = [];
  let interrupted = false;
  let rateLimitStop: RateLimitStopInfo | null = null;

  const saveProgress = (isInterrupted: boolean, rateLimit: RateLimitStopInfo | null = rateLimitStop) => {
    const report = buildEvalSummaryReport(results, {
      model: groqModel,
      plannedIntents: selected.length,
      interrupted: isInterrupted,
      rateLimit,
      inputCostPer1M: process.env.GROQ_INPUT_COST_PER_1M,
      outputCostPer1M: process.env.GROQ_OUTPUT_COST_PER_1M,
    });
    persistEvalReports(report, REPORT_JSON_PATH, REPORT_MD_PATH);
    return report;
  };

  const onSigint = () => {
    if (interrupted) return;
    interrupted = true;
    const partial = saveProgress(true);
    console.log(
      `\n[eval] Interrupted (SIGINT). Saved ${partial.completedIntents}/${partial.plannedIntents} completed intent(s) (${partial.remainingIntents} remaining) to:\n- ${REPORT_MD_PATH}\n- ${REPORT_JSON_PATH}`
    );
    process.exit(130);
  };

  process.on("SIGINT", onSigint);

  try {
    for (let idx = 0; idx < selected.length; idx++) {
      if (interrupted) break;
      const intent = selected[idx]!;
      let result: IntentRunResult;
      try {
        result = await runSingleIntent(intent, { apiUrl, mcpUrl, groqApiKey, groqModel });
      } catch (err) {
        result = {
          intentId: intent.id,
          city: intent.profile.city,
          diet: intent.profile.diet,
          allergens: intent.profile.allergens,
          text: intent.text,
          status: "fail",
          violations: [err instanceof Error ? err.message : "Failed to run intent"],
          checks: [{ key: "runner", status: "fail", detail: "Intent runner error" }],
          mcpToolCalls: 0,
          toolNames: [],
          latencyMs: 0,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
          usageReportedByGroq: false,
          responsePreview: "",
        };
      }

      results.push(result);
      const dailyStop = detectDailyRateLimitStop(result.violations);
      if (dailyStop) {
        rateLimitStop = dailyStop;
      }

      // Save both JSON and Markdown reports incrementally after every completed intent
      saveProgress(false, rateLimitStop);

      console.log(
        `[${idx + 1}/${selected.length}] Intent #${result.intentId} (${result.city}/${result.diet}) -> ${result.status.toUpperCase()} | tools=${result.mcpToolCalls} | ${result.latencyMs}ms`
      );

      if (rateLimitStop) {
        console.warn(
          `\n[eval] Stopping evaluation early due to ${rateLimitStop.category} (${rateLimitStop.resetInfo ?? "reset info unavailable"}). Saved ${results.length}/${selected.length} intent(s); ${selected.length - results.length} unexecuted intent(s) left out of FAIL count.`
        );
        break;
      }

      if (idx < selected.length - 1 && delayMs > 0 && !interrupted) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  } finally {
    process.off("SIGINT", onSigint);
  }

  const report = saveProgress(interrupted, rateLimitStop);
  console.log(`\nEvaluation complete: ${report.passedCount}/${report.intentsTested} passed (${report.successRatePercent}%).`);
  console.log(`Reports written to:\n- ${REPORT_MD_PATH}\n- ${REPORT_JSON_PATH}`);
}

main().catch((err) => {
  console.error("Evaluation failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

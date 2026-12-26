import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AssertionCheck, EvalStatus } from "./assertions.js";

export interface IntentRunResult {
  intentId: number;
  city: string;
  diet: string;
  allergens: string[];
  text: string;
  status: EvalStatus;
  violations: string[];
  checks: AssertionCheck[];
  mcpToolCalls: number;
  toolNames: string[];
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  usageReportedByGroq: boolean;
  responsePreview: string;
}

export interface CostCalculationResult {
  ratesConfigured: boolean;
  inputCostPer1M: number | null;
  outputCostPer1M: number | null;
  estimatedCostUsd: number | null;
  display: string;
}

export interface RateLimitStopInfo {
  category: "RATE_LIMIT_RPD" | "RATE_LIMIT_TPD";
  resetInfo: string | null;
  detail: string;
}

export function detectDailyRateLimitStop(messages: readonly string[]): RateLimitStopInfo | null {
  for (const msg of messages) {
    const isRpd = /\bRATE_LIMIT_RPD\b|requests per day|\bRPD\b/i.test(msg);
    const isTpd = !isRpd && /\bRATE_LIMIT_TPD\b|tokens per day|\bTPD\b/i.test(msg);
    if (!isRpd && !isTpd) continue;

    const parts: string[] = [];
    const tryAgainMatch = /Please try again in ([^."]+)/i.exec(msg);
    if (tryAgainMatch) parts.push(`retry in ${tryAgainMatch[1]!.trim()}`);
    const retryAfterMatch = /retry-after=([^\s,\]]+)/i.exec(msg);
    if (retryAfterMatch) parts.push(`retry-after=${retryAfterMatch[1]}s`);
    const resetReqMatch = /x-ratelimit-reset-requests=([^\s,\]]+)/i.exec(msg);
    if (resetReqMatch) parts.push(`reset-requests=${resetReqMatch[1]}`);
    const resetTokMatch = /x-ratelimit-reset-tokens=([^\s,\]]+)/i.exec(msg);
    if (resetTokMatch) parts.push(`reset-tokens=${resetTokMatch[1]}`);

    return {
      category: isRpd ? "RATE_LIMIT_RPD" : "RATE_LIMIT_TPD",
      resetInfo: parts.length > 0 ? parts.join(", ") : null,
      detail: msg,
    };
  }
  return null;
}

export interface EvalSummaryReport {
  generatedAt: string;
  model: string;
  status: "completed" | "interrupted" | "rate_limited";
  interrupted: boolean;
  rateLimited: boolean;
  rateLimit: RateLimitStopInfo | null;
  plannedIntents: number;
  completedIntents: number;
  remainingIntents: number;
  intentsTested: number;
  passedCount: number;
  failedCount: number;
  inconclusiveCount: number;
  successRatePercent: number;
  totalConstraintViolations: number;
  totalMcpToolCalls: number;
  avgMcpToolCallsPerIntent: number;
  avgLatencyMs: number;
  actualPromptTokens: number;
  actualCompletionTokens: number;
  actualTotalTokens: number;
  intentsWithReportedUsage: number;
  intentsMissingUsage: number;
  cost: CostCalculationResult;
  results: IntentRunResult[];
}

export function calculateGroqCost(
  promptTokens: number,
  completionTokens: number,
  intentsWithReportedUsage: number,
  inputRateRaw?: string,
  outputRateRaw?: string
): CostCalculationResult {
  const inRate = inputRateRaw !== undefined && inputRateRaw.trim() !== "" ? Number(inputRateRaw) : NaN;
  const outRate = outputRateRaw !== undefined && outputRateRaw.trim() !== "" ? Number(outputRateRaw) : NaN;

  if (!Number.isFinite(inRate) || inRate < 0 || !Number.isFinite(outRate) || outRate < 0) {
    return {
      ratesConfigured: false,
      inputCostPer1M: null,
      outputCostPer1M: null,
      estimatedCostUsd: null,
      display: "Rate not set",
    };
  }

  if (intentsWithReportedUsage === 0) {
    return {
      ratesConfigured: true,
      inputCostPer1M: inRate,
      outputCostPer1M: outRate,
      estimatedCostUsd: null,
      display: "Usage data unavailable",
    };
  }

  const usd = (promptTokens / 1_000_000) * inRate + (completionTokens / 1_000_000) * outRate;
  return {
    ratesConfigured: true,
    inputCostPer1M: inRate,
    outputCostPer1M: outRate,
    estimatedCostUsd: Number(usd.toFixed(6)),
    display: `$${usd.toFixed(6)}`,
  };
}

export function buildEvalSummaryReport(
  results: IntentRunResult[],
  options: {
    model: string;
    plannedIntents?: number;
    interrupted?: boolean;
    rateLimit?: RateLimitStopInfo | null;
    inputCostPer1M?: string;
    outputCostPer1M?: string;
  }
): EvalSummaryReport {
  const intentsTested = results.length;
  const plannedIntents = Math.max(intentsTested, options.plannedIntents ?? intentsTested);
  const rateLimit = options.rateLimit ?? null;
  const rateLimited = Boolean(rateLimit);
  const interrupted = Boolean(options.interrupted) || rateLimited;
  const status: EvalSummaryReport["status"] = rateLimited
    ? "rate_limited"
    : interrupted
      ? "interrupted"
      : "completed";
  const remainingIntents = Math.max(0, plannedIntents - intentsTested);
  const passedCount = results.filter((r) => r.status === "pass").length;
  const failedCount = results.filter((r) => r.status === "fail").length;
  const inconclusiveCount = results.filter((r) => r.status === "inconclusive").length;

  // Strictly count only "pass" toward success rate (inconclusive is NEVER counted as pass)
  const successRatePercent =
    intentsTested > 0 ? Number(((passedCount / intentsTested) * 100).toFixed(2)) : 0;

  const totalConstraintViolations = results.reduce((sum, r) => sum + r.violations.length, 0);
  const totalMcpToolCalls = results.reduce((sum, r) => sum + r.mcpToolCalls, 0);
  const avgMcpToolCallsPerIntent =
    intentsTested > 0 ? Number((totalMcpToolCalls / intentsTested).toFixed(2)) : 0;
  const avgLatencyMs =
    intentsTested > 0
      ? Math.round(results.reduce((sum, r) => sum + r.latencyMs, 0) / intentsTested)
      : 0;

  const intentsWithReportedUsage = results.filter((r) => r.usageReportedByGroq).length;
  const intentsMissingUsage = intentsTested - intentsWithReportedUsage;
  const actualPromptTokens = results.reduce((sum, r) => sum + (r.promptTokens ?? 0), 0);
  const actualCompletionTokens = results.reduce((sum, r) => sum + (r.completionTokens ?? 0), 0);
  const actualTotalTokens = results.reduce((sum, r) => sum + (r.totalTokens ?? 0), 0);

  const cost = calculateGroqCost(
    actualPromptTokens,
    actualCompletionTokens,
    intentsWithReportedUsage,
    options.inputCostPer1M,
    options.outputCostPer1M
  );

  return {
    generatedAt: new Date().toISOString(),
    model: options.model,
    status,
    interrupted,
    rateLimited,
    rateLimit,
    plannedIntents,
    completedIntents: intentsTested,
    remainingIntents,
    intentsTested,
    passedCount,
    failedCount,
    inconclusiveCount,
    successRatePercent,
    totalConstraintViolations,
    totalMcpToolCalls,
    avgMcpToolCallsPerIntent,
    avgLatencyMs,
    actualPromptTokens,
    actualCompletionTokens,
    actualTotalTokens,
    intentsWithReportedUsage,
    intentsMissingUsage,
    cost,
    results,
  };
}

export function formatEvalReportMarkdown(report: EvalSummaryReport): string {
  const tokenLine =
    report.intentsWithReportedUsage > 0
      ? `${report.actualTotalTokens.toLocaleString()} (${report.actualPromptTokens.toLocaleString()} prompt + ${report.actualCompletionTokens.toLocaleString()} completion across ${report.intentsWithReportedUsage}/${report.intentsTested} intents)`
      : "Unavailable (Groq did not report streaming usage)";

  const rows = report.results
    .map((r) => {
      const icon = r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "INCONCLUSIVE";
      const tools = r.toolNames.length > 0 ? `${r.mcpToolCalls} (${r.toolNames.join(", ")})` : "0";
      const tokens = r.usageReportedByGroq && r.totalTokens !== null ? String(r.totalTokens) : "N/A";
      const notes =
        r.violations.length > 0
          ? r.violations.join("; ")
          : r.checks.map((c) => `${c.key}: ${c.status}`).join(", ");
      const safeText = r.text.replaceAll("|", "\\|").slice(0, 55);
      return `| #${r.intentId} | ${r.city} | ${r.diet} | ${safeText} | **${icon}** | ${tools} | ${r.latencyMs} ms | ${tokens} | ${notes.replaceAll("|", "\\|")} |`;
    })
    .join("\n");

  const statusHeader =
    report.status === "rate_limited"
      ? "RATE_LIMITED"
      : report.interrupted
        ? "INTERRUPTED"
        : "COMPLETED";
  const statusCell =
    report.status === "rate_limited"
      ? "RATE_LIMITED (stopped early)"
      : report.interrupted
        ? "INTERRUPTED (partial)"
        : "COMPLETED";
  const rateLimitRows = report.rateLimit
    ? `\n| Rate-limit category | **${report.rateLimit.category}** |\n| Rate-limit reset | ${report.rateLimit.resetInfo ?? "Not provided"} |`
    : "";

  return `# Twiggy Genie — End-to-End Evaluation Report

Generated: ${report.generatedAt}  
Model: \`${report.model}\`  
Run Status: **${statusHeader}**

## Aggregate Metrics

| Metric | Value |
| --- | --- |
| Run status | **${statusCell}** |${rateLimitRows}
| Completed intents | **${report.completedIntents} / ${report.plannedIntents}** |
| Remaining intents | **${report.remainingIntents}** |
| Number of intents tested | **${report.intentsTested}** |
| Successful intents (PASS) | **${report.passedCount}** |
| Failed intents (FAIL) | **${report.failedCount}** |
| Inconclusive intents | **${report.inconclusiveCount}** |
| Success rate | **${report.successRatePercent}%** *(inconclusive not counted as pass)* |
| Total constraint violations | **${report.totalConstraintViolations}** |
| Average MCP tool calls per intent | **${report.avgMcpToolCallsPerIntent}** (total: ${report.totalMcpToolCalls}) |
| Average response latency | **${report.avgLatencyMs} ms** |
| Actual Groq tokens used | ${tokenLine} |
| Estimated AI API cost | **${report.cost.display}** |

## Per-Intent Results

| ID | City | Diet | Request | Status | MCP Tool Calls | Latency | Tokens | Notes / Checks |
| ---: | --- | --- | --- | --- | --- | ---: | ---: | --- |
${rows}
`;
}

export function persistEvalReports(
  report: EvalSummaryReport,
  jsonPath: string,
  mdPath: string
): void {
  mkdirSync(path.dirname(jsonPath), { recursive: true });
  mkdirSync(path.dirname(mdPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  writeFileSync(mdPath, formatEvalReportMarkdown(report), "utf8");
}

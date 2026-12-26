"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Loader2,
  Wrench,
} from "lucide-react";
import type { ToolActivityItem } from "@/types/ui";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Search Restaurants",
  get_menu: "Get Restaurant Menu",
  add_to_cart: "Add to Cart",
  view_cart: "View Cart",
  preview_order: "Preview Order",
  place_order: "Place Confirmed Order",
  track_order: "Track Order",
  cancel_order: "Cancel Order",
};

function formatInputSummary(args: Record<string, unknown>): string {
  const entries = Object.entries(args).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return "No arguments";
  return entries
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
    .join(" · ");
}

export function ToolActivityCard({ tool }: { tool: ToolActivityItem }) {
  const [expanded, setExpanded] = useState(false);
  const label = TOOL_LABELS[tool.name] ?? tool.name;
  const inputSummary = formatInputSummary(tool.args);

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/90 text-xs shadow-xs animate-fade-in">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <div className="flex min-w-0 items-center gap-2">
          {tool.status === "running" && (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-orange-600" />
          )}
          {tool.status === "completed" && (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          )}
          {tool.status === "error" && (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
          )}
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-800 ring-1 ring-stone-200">
            <Wrench className="h-2.5 w-2.5 text-orange-500" />
            {tool.name}
          </span>
          <span className="truncate font-medium text-stone-600">{label}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              tool.status === "running"
                ? "bg-amber-100 text-amber-800"
                : tool.status === "completed"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-rose-100 text-rose-800"
            }`}
          >
            {tool.status}
          </span>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-stone-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-stone-400" />
          )}
        </div>
      </button>

      {/* Always-visible input & result/error summary */}
      <div className="border-t border-stone-200/70 px-3 py-1.5 text-[11px] text-stone-600">
        <p className="truncate">
          <span className="font-semibold text-stone-700">Input:</span> {inputSummary}
        </p>
        {tool.summary && (
          <p
            className={`mt-0.5 ${
              tool.status === "error" ? "font-medium text-rose-700" : "text-stone-700"
            }`}
          >
            <span className="font-semibold">
              {tool.status === "error" ? "Error:" : "Result:"}
            </span>{" "}
            {tool.summary}
          </p>
        )}
      </div>

      {/* Expandable raw MCP payload */}
      {expanded && (
        <div className="border-t border-stone-200 bg-stone-900 p-2.5 text-[11px] text-stone-100 rounded-b-xl overflow-x-auto">
          <pre className="whitespace-pre-wrap break-words">
            {JSON.stringify({ args: tool.args, result: tool.result ?? null }, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

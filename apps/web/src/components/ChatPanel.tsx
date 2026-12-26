"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send, Sparkles, User, AlertCircle, UtensilsCrossed } from "lucide-react";
import type { UiMessage } from "@/types/ui";
import { ToolActivityCard } from "./ToolActivityCard";

interface ChatPanelProps {
  messages: UiMessage[];
  isSending: boolean;
  error: string | null;
  onSendMessage: (text: string) => void;
}

const STARTER_PROMPTS = [
  "Find open South Indian restaurants in Bengaluru",
  "Show menu for R001 with veg options",
  "Add 1x D0001 to my cart",
  "View my cart",
];

function SimpleFormattedText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={idx}>
            {parts.map((part, pIdx) => {
              if (part.startsWith("**") && part.endsWith("**")) {
                return (
                  <strong key={pIdx} className="font-semibold">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith("`") && part.endsWith("`")) {
                return (
                  <code
                    key={pIdx}
                    className="rounded bg-stone-200/70 px-1.5 py-0.5 font-mono text-xs text-stone-900"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <span key={pIdx}>{part}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export function ChatPanel({ messages, isSending, error, onSendMessage }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isSending) return;
    onSendMessage(input);
    setInput("");
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-[#FAF8F5]">
      {/* Scrollable conversation area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md">
              <UtensilsCrossed className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-stone-900">
              What are you craving today?
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              Ask Twiggy Genie to search restaurants across 6 Indian cities, check menus with your
              dietary & allergen rules, manage your cart, and place confirmed orders over MCP.
            </p>

            <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSendMessage(prompt)}
                  className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-left text-xs font-medium text-stone-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50/40"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-3 animate-fade-in ${
                    isUser ? "flex-row-reverse" : ""
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-xs ${
                      isUser
                        ? "bg-stone-900 text-white"
                        : "bg-gradient-to-br from-orange-500 to-amber-600 text-white"
                    }`}
                  >
                    {isUser ? <User className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                  </div>

                  <div className={`min-w-0 max-w-[85%] space-y-2 ${isUser ? "items-end" : ""}`}>
                    {/* Visible MCP tool calls inside assistant turn */}
                    {!isUser && msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.toolCalls.map((tool) => (
                          <ToolActivityCard key={tool.id} tool={tool} />
                        ))}
                      </div>
                    )}

                    {/* Message bubble */}
                    {(msg.content || msg.isStreaming) && (
                      <div
                        className={`rounded-2xl px-4 py-3 shadow-xs ${
                          isUser
                            ? "bg-stone-900 text-white"
                            : "border border-stone-200 bg-white text-stone-800"
                        }`}
                      >
                        {msg.content ? (
                          <SimpleFormattedText text={msg.content} />
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-stone-400">
                            <span className="h-2 w-2 animate-pulse rounded-full bg-orange-500" />
                            Thinking with MCP tools...
                          </span>
                        )}
                        {msg.isStreaming && msg.content && (
                          <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-orange-500 align-middle" />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Error banner */}
      {error && (
        <div className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800 sm:mx-6">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-stone-200 bg-white px-4 py-3 sm:px-6">
        <form onSubmit={handleSubmit} className="mx-auto flex max-w-3xl items-center gap-2.5">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Twiggy Genie (e.g. 'Find Chinese in Mumbai' or 'Show menu for R001')..."
            disabled={isSending}
            aria-label="Message Twiggy Genie"
            className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-4 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}

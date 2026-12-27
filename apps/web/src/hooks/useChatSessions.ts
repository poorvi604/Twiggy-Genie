"use client";

import { useCallback, useEffect, useState } from "react";
import type { ChatMemory } from "@/lib/ai/types";
import { normalizeChatMemory, sanitizeChatHistoryForApi } from "@/lib/chat-request";
import type { ChatThread, ToolActivityItem, UiMessage } from "@/types/ui";

const STORAGE_KEY = "twiggy_genie_threads_v1";

function createEmptyThread(): ChatThread {
  const id = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    title: "New food order",
    messages: [],
    memory: {},
    updatedAt: new Date().toISOString(),
  };
}

export function useChatSessions(options: {
  onCartUpdated: () => void;
  onOrderUpdated: () => void;
}) {
  const [threads, setThreads] = useState<ChatThread[]>(() => [createEmptyThread()]);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0]!.id);
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate saved chat history from localStorage on client mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatThread[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setThreads(parsed);
          setActiveThreadId(parsed[0]!.id);
        }
      }
    } catch {
      // Ignore malformed localStorage
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
    } catch {
      // Ignore storage quota errors
    }
  }, [threads, hydrated]);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0]!;

  const createNewChat = useCallback(() => {
    const next = createEmptyThread();
    setThreads((prev) => [next, ...prev]);
    setActiveThreadId(next.id);
    setChatError(null);
  }, []);

  const selectThread = useCallback((id: string) => {
    setActiveThreadId(id);
    setChatError(null);
  }, []);

  const clearActiveConversation = useCallback(() => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              title: "New food order",
              messages: [],
              memory: {},
              updatedAt: new Date().toISOString(),
            }
          : t
      )
    );
    setChatError(null);
  }, [activeThread.id]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isSending) return;

      setChatError(null);
      setIsSending(true);

      const userMsg: UiMessage = {
        id: `m_u_${Date.now()}`,
        role: "user",
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      const assistantId = `m_a_${Date.now()}`;
      const assistantPlaceholder: UiMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        toolCalls: [],
        isStreaming: true,
        createdAt: new Date().toISOString(),
      };

      const threadId = activeThread.id;
      const historyForApi = sanitizeChatHistoryForApi(
        activeThread.messages,
        { role: "user", content: userMsg.content },
        30
      );
      const currentMemory = normalizeChatMemory(activeThread.memory);

      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                title: t.messages.length === 0 ? trimmed.slice(0, 42) : t.title,
                messages: [...t.messages, userMsg, assistantPlaceholder],
                updatedAt: new Date().toISOString(),
              }
            : t
        )
      );

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: historyForApi,
            memory: currentMemory,
          }),
        });

        if (!response.ok || !response.body) {
          const errJson = (await response.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(errJson?.error?.message ?? `Chat request failed (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const updateAssistant = (updater: (msg: UiMessage) => UiMessage) => {
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? {
                    ...t,
                    messages: t.messages.map((m) => (m.id === assistantId ? updater(m) : m)),
                    updatedAt: new Date().toISOString(),
                  }
                : t
            )
          );
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n\n");
          buffer = lines.pop() ?? "";

          for (const block of lines) {
            const dataLine = block
              .split("\n")
              .find((l) => l.startsWith("data: "));
            if (!dataLine) continue;

            const payload = JSON.parse(dataLine.slice(6)) as {
              type: string;
              content?: string;
              id?: string;
              name?: string;
              args?: Record<string, unknown>;
              ok?: boolean;
              summary?: string;
              result?: unknown;
              memory?: ChatMemory;
              message?: string;
            };

            if (payload.type === "token" && payload.content) {
              updateAssistant((m) => ({ ...m, content: m.content + payload.content }));
            } else if (payload.type === "tool_call" && payload.id && payload.name) {
              const nextTool: ToolActivityItem = {
                id: payload.id,
                name: payload.name,
                args: payload.args ?? {},
                status: "running",
              };
              updateAssistant((m) => ({
                ...m,
                toolCalls: [...(m.toolCalls ?? []), nextTool],
              }));
            } else if (payload.type === "tool_result" && payload.id) {
              updateAssistant((m) => ({
                ...m,
                toolCalls: (m.toolCalls ?? []).map((tc) =>
                  tc.id === payload.id
                    ? {
                        ...tc,
                        status: payload.ok ? "completed" : "error",
                        summary: payload.summary,
                        result: payload.result,
                      }
                    : tc
                ),
              }));
            } else if (payload.type === "memory" && payload.memory) {
              setThreads((prev) =>
                prev.map((t) => (t.id === threadId ? { ...t, memory: payload.memory! } : t))
              );
            } else if (payload.type === "cart_updated") {
              options.onCartUpdated();
            } else if (payload.type === "order_updated") {
              options.onOrderUpdated();
            } else if (payload.type === "error" && payload.message) {
              setChatError(payload.message);
              updateAssistant((m) => ({
                ...m,
                error: payload.message,
                content: m.content || `⚠️ ${payload.message}`,
              }));
            }
          }
        }

        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === assistantId ? { ...m, isStreaming: false } : m
                  ),
                }
              : t
          )
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Failed to send message";
        setChatError(msg);
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === assistantId
                      ? { ...m, isStreaming: false, error: msg, content: m.content || `⚠️ ${msg}` }
                      : m
                  ),
                }
              : t
          )
        );
      } finally {
        setIsSending(false);
      }
    },
    [activeThread, isSending, options]
  );

  return {
    threads,
    activeThread,
    isSending,
    chatError,
    createNewChat,
    selectThread,
    clearActiveConversation,
    sendMessage,
  };
}

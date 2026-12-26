"use client";

import { MessageSquarePlus, Trash2, Sparkles, SlidersHorizontal, MessagesSquare, X } from "lucide-react";
import type { UserProfile } from "@/lib/session";
import type { ChatThread } from "@/types/ui";

interface SidebarProps {
  threads: ChatThread[];
  activeThreadId: string;
  profile: UserProfile | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onClearConversation: () => void;
  onOpenProfile: () => void;
}

export function Sidebar({
  threads,
  activeThreadId,
  profile,
  mobileOpen,
  onCloseMobile,
  onNewChat,
  onSelectThread,
  onClearConversation,
  onOpenProfile,
}: SidebarProps) {
  const content = (
    <aside className="flex h-full w-72 flex-col border-r border-stone-200 bg-white">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-stone-900">Twiggy Genie</h1>
            <p className="text-[11px] font-medium text-stone-500">AI Food Ordering · MCP</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary actions */}
      <div className="space-y-2 p-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 active:scale-[0.99]"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </button>
        <button
          type="button"
          onClick={onClearConversation}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear Conversation
        </button>
      </div>

      {/* Chat History */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
          Chat History
        </p>
        <div className="space-y-1">
          {threads.map((thread) => {
            const active = thread.id === activeThreadId;
            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => {
                  onSelectThread(thread.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                  active
                    ? "bg-orange-50 font-semibold text-orange-900 ring-1 ring-orange-200"
                    : "text-stone-700 hover:bg-stone-100"
                }`}
              >
                <MessagesSquare
                  className={`h-4 w-4 shrink-0 ${active ? "text-orange-600" : "text-stone-400"}`}
                />
                <span className="truncate">{thread.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dietary & Delivery Profile Summary */}
      <div className="border-t border-stone-100 p-3">
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex w-full items-start justify-between rounded-xl border border-stone-200 bg-stone-50/80 p-3 text-left transition hover:border-orange-300 hover:bg-orange-50/50"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
              <SlidersHorizontal className="h-3.5 w-3.5 text-orange-600" />
              Dietary & Delivery Profile
            </div>
            <p className="mt-1 truncate text-[11px] text-stone-600">
              Diet: <span className="font-medium capitalize">{profile?.diet ?? "any"}</span>
              {profile?.city ? ` · ${profile.city}` : ""}
            </p>
            <p className="truncate text-[11px] text-stone-500">
              {profile?.allergens?.length
                ? `No: ${profile.allergens.join(", ")}`
                : "No allergen exclusions"}
            </p>
          </div>
          <span className="ml-2 shrink-0 text-[11px] font-semibold text-orange-600">Edit</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden h-full lg:block">{content}</div>

      {/* Mobile slide-over sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-stone-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}

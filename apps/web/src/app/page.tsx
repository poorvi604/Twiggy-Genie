"use client";

import { useState } from "react";
import { Menu, ShoppingBag, Sparkles } from "lucide-react";
import { CartPanel } from "@/components/CartPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { ProfileModal } from "@/components/ProfileModal";
import { Sidebar } from "@/components/Sidebar";
import { useChatSessions } from "@/hooks/useChatSessions";
import { useCommerceState } from "@/hooks/useCommerceState";

export default function TwiggyGeniePage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const commerce = useCommerceState();

  const chat = useChatSessions({
    onCartUpdated: () => {
      void commerce.refreshCart();
    },
    onOrderUpdated: () => {
      void commerce.refreshCart();
      void commerce.refreshOrders();
    },
  });

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#FAF8F5]">
      {/* Mobile/Tablet Top Bar */}
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 xl:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            className="rounded-lg p-1.5 text-stone-700 hover:bg-stone-100 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-600" />
            <span className="text-sm font-bold text-stone-900">Twiggy Genie</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCartOpen(true)}
          aria-label="Open cart"
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-900 ring-1 ring-orange-200"
        >
          <ShoppingBag className="h-4 w-4 text-orange-600" />
          <span>Cart</span>
          {commerce.cart && commerce.cart.itemCount > 0 && (
            <span className="rounded-full bg-orange-600 px-1.5 py-0.2 text-[10px] text-white">
              {commerce.cart.itemCount}
            </span>
          )}
        </button>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          threads={chat.threads}
          activeThreadId={chat.activeThread.id}
          profile={commerce.profile}
          mobileOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
          onNewChat={chat.createNewChat}
          onSelectThread={chat.selectThread}
          onClearConversation={chat.clearActiveConversation}
          onOpenProfile={() => setProfileOpen(true)}
        />

        <ChatPanel
          messages={chat.activeThread.messages}
          isSending={chat.isSending}
          error={chat.chatError}
          onSendMessage={(text) => void chat.sendMessage(text)}
        />

        <CartPanel
          cart={commerce.cart}
          orders={commerce.orders}
          preview={commerce.preview}
          loadingCart={commerce.loadingCart}
          actionBusy={commerce.actionBusy}
          commerceError={commerce.commerceError}
          defaultAddress={commerce.profile?.address ?? ""}
          mobileOpen={cartOpen}
          onCloseMobile={() => setCartOpen(false)}
          onUpdateItem={(dishId, qty) => void commerce.updateCartItem(dishId, qty)}
          onClearCart={() => void commerce.clearCart()}
          onPreviewOrder={(addr) => void commerce.createOrderPreview(addr)}
          onCancelPreview={() => commerce.setPreview(null)}
          onConfirmOrder={(previewId, hv) => void commerce.confirmAndPlaceOrder(previewId, hv)}
          onSimulateOrder={(id) => void commerce.simulateOrder(id)}
          onCancelOrder={(id) => void commerce.cancelOrder(id)}
        />
      </div>

      <ProfileModal
        key={commerce.profile?.id ?? "no-profile"}
        profile={commerce.profile}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onSave={commerce.saveProfile}
      />
    </div>
  );
}

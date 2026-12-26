"use client";

import { useCallback, useEffect, useState } from "react";
import type { UserProfile } from "@/lib/session";
import type { CartData, OrderData, OrderPreviewData } from "@/types/ui";

export function useCommerceState() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartData | null>(null);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [preview, setPreview] = useState<OrderPreviewData | null>(null);
  const [loadingCart, setLoadingCart] = useState(true);
  const [commerceError, setCommerceError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const refreshProfile = useCallback(async () => {
    const res = await fetch("/api/profile", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { data: UserProfile };
      setProfile(json.data);
    }
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      const json = (await res.json()) as { data?: CartData; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to load cart");
      setCart(json.data ?? null);
      setCommerceError(null);
    } catch (err) {
      setCommerceError(err instanceof Error ? err.message : "Unable to load cart");
    } finally {
      setLoadingCart(false);
    }
  }, []);

  const refreshOrders = useCallback(async () => {
    const res = await fetch("/api/orders", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { data: OrderData[] };
      setOrders(json.data ?? []);
    }
  }, []);

  useEffect(() => {
    void refreshProfile().then(() => Promise.all([refreshCart(), refreshOrders()]));
  }, [refreshProfile, refreshCart, refreshOrders]);

  const updateCartItem = useCallback(
    async (dishId: string, quantity: number) => {
      setActionBusy(true);
      setCommerceError(null);
      try {
        const res = await fetch("/api/cart", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dishId, quantity }),
        });
        const json = (await res.json()) as { data?: CartData; error?: { message?: string } };
        if (!res.ok) throw new Error(json.error?.message ?? "Failed to update item");
        setCart(json.data ?? null);
        setPreview(null); // Cart changed -> invalidate active preview
      } catch (err) {
        setCommerceError(err instanceof Error ? err.message : "Failed to update cart");
      } finally {
        setActionBusy(false);
      }
    },
    []
  );

  const clearCart = useCallback(async () => {
    setActionBusy(true);
    setCommerceError(null);
    try {
      const res = await fetch("/api/cart", { method: "DELETE" });
      const json = (await res.json()) as { data?: CartData; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to clear cart");
      setCart(json.data ?? null);
      setPreview(null);
    } catch (err) {
      setCommerceError(err instanceof Error ? err.message : "Failed to clear cart");
    } finally {
      setActionBusy(false);
    }
  }, []);

  const createOrderPreview = useCallback(async (deliveryAddress: string) => {
    setActionBusy(true);
    setCommerceError(null);
    try {
      const res = await fetch("/api/orders/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryAddress }),
      });
      const json = (await res.json()) as { data?: OrderPreviewData; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Preview failed");
      setPreview(json.data ?? null);
      return json.data ?? null;
    } catch (err) {
      setCommerceError(err instanceof Error ? err.message : "Order preview failed");
      return null;
    } finally {
      setActionBusy(false);
    }
  }, []);

  const confirmAndPlaceOrder = useCallback(
    async (previewId: string, highValueConfirmed: boolean) => {
      setActionBusy(true);
      setCommerceError(null);
      try {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            previewId,
            confirmed: true,
            highValueConfirmed,
          }),
        });
        const json = (await res.json()) as { data?: OrderData; error?: { message?: string } };
        if (!res.ok) throw new Error(json.error?.message ?? "Order placement failed");
        setPreview(null);
        await Promise.all([refreshCart(), refreshOrders()]);
        return json.data ?? null;
      } catch (err) {
        setCommerceError(err instanceof Error ? err.message : "Failed to place order");
        return null;
      } finally {
        setActionBusy(false);
      }
    },
    [refreshCart, refreshOrders]
  );

  const cancelOrder = useCallback(
    async (orderId: string) => {
      setActionBusy(true);
      setCommerceError(null);
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Cancelled from Twiggy Genie cart panel" }),
        });
        const json = (await res.json()) as { error?: { message?: string } };
        if (!res.ok) throw new Error(json.error?.message ?? "Cancel failed");
        await refreshOrders();
      } catch (err) {
        setCommerceError(err instanceof Error ? err.message : "Failed to cancel order");
      } finally {
        setActionBusy(false);
      }
    },
    [refreshOrders]
  );

  const simulateOrder = useCallback(
    async (orderId: string) => {
      setActionBusy(true);
      setCommerceError(null);
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/simulate`, {
          method: "POST",
        });
        const json = (await res.json()) as { error?: { message?: string } };
        if (!res.ok) throw new Error(json.error?.message ?? "Simulation failed");
        await refreshOrders();
      } catch (err) {
        setCommerceError(err instanceof Error ? err.message : "Failed to advance order");
      } finally {
        setActionBusy(false);
      }
    },
    [refreshOrders]
  );

  const saveProfile = useCallback(
    async (updates: {
      city?: string | null;
      diet?: "veg" | "jain" | "eggetarian" | "nonveg" | null;
      allergens?: string[];
      address?: string | null;
    }) => {
      setActionBusy(true);
      setCommerceError(null);
      try {
        const res = await fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updates),
        });
        const json = (await res.json()) as { data?: UserProfile; error?: { message?: string } };
        if (!res.ok) throw new Error(json.error?.message ?? "Profile update failed");
        setProfile(json.data ?? null);
        await refreshCart();
        return true;
      } catch (err) {
        setCommerceError(err instanceof Error ? err.message : "Profile update failed");
        return false;
      } finally {
        setActionBusy(false);
      }
    },
    [refreshCart]
  );

  return {
    profile,
    cart,
    orders,
    preview,
    setPreview,
    loadingCart,
    commerceError,
    actionBusy,
    refreshCart,
    refreshOrders,
    updateCartItem,
    clearCart,
    createOrderPreview,
    confirmAndPlaceOrder,
    cancelOrder,
    simulateOrder,
    saveProfile,
  };
}

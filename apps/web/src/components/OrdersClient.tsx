"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import type { CartData, OrderData } from "@/types/ui";

interface ReorderResponseData {
  cart: CartData;
  skippedItems: Array<{ dishId: string; dishName: string; reason: string }>;
  addedCount: number;
  orderPlaced: false;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  PLACED: "bg-[#FFF4D9] text-[#064E36] border-[#FF7900]/30",
  CONFIRMED: "bg-[#16A34A]/15 text-[#064E36] border-[#16A34A]/30",
  PREPARING: "bg-[#FF7900]/15 text-[#9A3412] border-[#FF7900]/30",
  OUT_FOR_DELIVERY: "bg-sky-50 text-sky-900 border-sky-200",
  DELIVERED: "bg-[#16A34A] text-white border-[#16A34A]",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

export function OrdersClient({ initialOrderId }: { initialOrderId?: string }) {
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reorderResult, setReorderResult] = useState<ReorderResponseData | null>(null);

  const loadOrders = useCallback(async (focusOrderId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      const json = (await res.json()) as {
        data?: OrderData[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Failed to load order history.");
      }
      const list = json.data ?? [];
      setOrders(list);
      if (focusOrderId) {
        const match = list.find((o) => o.id === focusOrderId) ?? list[0] ?? null;
        setSelectedOrder(match);
      } else if (list.length > 0) {
        setSelectedOrder((prev) =>
          prev ? list.find((o) => o.id === prev.id) ?? list[0]! : list[0]!
        );
      } else {
        setSelectedOrder(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load order history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders(initialOrderId);
  }, [loadOrders, initialOrderId]);

  const refreshOrderDetail = async (orderId: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        data?: OrderData;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message ?? "Failed to load order details.");
      }
      setSelectedOrder(json.data);
      setOrders((prev) => prev.map((o) => (o.id === json.data!.id ? json.data! : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to refresh order.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSimulate = async (orderId: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/simulate`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        data?: OrderData;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message ?? "Failed to advance order status.");
      }
      setSelectedOrder(json.data);
      setOrders((prev) => prev.map((o) => (o.id === json.data!.id ? json.data! : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to simulate order.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async (orderId: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by customer from My Orders" }),
      });
      const json = (await res.json()) as {
        data?: OrderData;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message ?? "Unable to cancel order.");
      }
      setSelectedOrder(json.data);
      setOrders((prev) => prev.map((o) => (o.id === json.data!.id ? json.data! : o)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to cancel order.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleReorder = async (orderId: string) => {
    setActionBusy(true);
    setError(null);
    setReorderResult(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/reorder`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        data?: ReorderResponseData;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message ?? "Unable to reorder this order.");
      }
      setReorderResult(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reorder this order.");
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFBF2] text-[#1C1917]">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold text-[#064E36]">My Orders</h1>
            <p className="mt-1 text-sm text-stone-600">
              Track active deliveries, inspect status history, cancel eligible orders, or safely
              rebuild your cart for review.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOrders(selectedOrder?.id)}
            className="inline-flex items-center gap-1.5 self-start rounded-xl border border-[#064E36]/20 bg-white px-3.5 py-2 text-xs font-bold text-[#064E36] hover:bg-[#FFF4D9]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}

        {/* Safe Reorder Cart Review Banner */}
        {reorderResult && (
          <div className="mt-5 rounded-2xl border border-[#16A34A]/40 bg-white p-5 shadow-xs">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#064E36]">
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                  Cart Rebuilt for Review ({reorderResult.addedCount} item(s) · Total ₹
                  {reorderResult.cart.pricing.total})
                </div>
                <p className="mt-1 text-xs text-stone-600">
                  No order has been placed automatically. Review your updated cart and confirm
                  explicitly before ordering.
                </p>
              </div>
              <Link
                href="/chat"
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#FF7900] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#E06B00]"
              >
                Review Cart &amp; Confirm in Chat
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {reorderResult.skippedItems.length > 0 && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-bold">Skipped unavailable or incompatible items:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {reorderResult.skippedItems.map((s) => (
                    <li key={s.dishId}>
                      <strong>{s.dishName}</strong> ({s.dishId}): {s.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {reorderResult.cart.warnings.length > 0 && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-[#FFF4D9] p-3 text-xs text-[#064E36]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF7900]" />
                <div className="space-y-1">
                  {reorderResult.cart.warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="mt-10 flex items-center gap-2 text-sm font-semibold text-[#064E36]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading your order history...
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-dashed border-stone-300 bg-white p-10 text-center">
            <Package className="mx-auto h-10 w-10 text-[#064E36]/40" />
            <h2 className="mt-3 text-lg font-extrabold text-[#064E36]">No Orders Yet</h2>
            <p className="mt-1 text-sm text-stone-600">
              Your placed orders will appear here with live tracking and safe reorder.
            </p>
            <Link
              href="/chat"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#FF7900] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#E06B00]"
            >
              <MessageSquare className="h-4 w-4" />
              Start Ordering
            </Link>
          </div>
        ) : (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* Order List */}
            <div className="space-y-3 lg:col-span-5">
              {orders.map((order) => {
                const selected = selectedOrder?.id === order.id;
                const badgeClass =
                  STATUS_BADGE_CLASS[order.status] ?? "bg-stone-100 text-stone-800 border-stone-200";
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrder(order)}
                    className={`w-full rounded-2xl border p-4 text-left transition ${
                      selected
                        ? "border-[#064E36] bg-white shadow-sm ring-1 ring-[#064E36]/20"
                        : "border-stone-200 bg-white/80 hover:border-[#FF7900]/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold text-[#064E36]">
                          {order.restaurant.name}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          Order #{order.id.slice(0, 10)} · {new Date(order.placedAt).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badgeClass}`}
                      >
                        {order.status}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="text-stone-600">{order.items.length} dish(es)</span>
                      <span className="font-extrabold text-[#064E36]">
                        ₹{order.pricing.total}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Order Details */}
            {selectedOrder && (
              <div className="rounded-3xl border border-[#064E36]/15 bg-white p-6 shadow-xs lg:col-span-7">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#FF7900]">
                      Order Details
                    </p>
                    <h2 className="mt-1 text-xl font-extrabold text-[#064E36]">
                      {selectedOrder.restaurant.name}
                    </h2>
                    <p className="text-xs text-stone-500">
                      ID: <code>{selectedOrder.id}</code> · Placed{" "}
                      {new Date(selectedOrder.placedAt).toLocaleString()}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-bold ${
                      STATUS_BADGE_CLASS[selectedOrder.status] ??
                      "bg-stone-100 text-stone-800 border-stone-200"
                    }`}
                  >
                    {selectedOrder.status}
                  </span>
                </div>

                {/* Delivery Address */}
                <div className="mt-4 flex items-start gap-2 rounded-xl bg-[#FFFBF2] p-3 text-xs text-stone-700">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#FF7900]" />
                  <div>
                    <span className="font-bold text-[#064E36]">Delivery Address: </span>
                    {selectedOrder.deliveryAddress}
                  </div>
                </div>

                {/* Ordered Items */}
                <div className="mt-5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#064E36]">
                    Items Ordered
                  </h3>
                  <div className="mt-2 divide-y divide-stone-100 text-sm">
                    {selectedOrder.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="font-semibold text-stone-900">
                            {item.quantity} × {item.dishName}
                          </p>
                          <p className="text-xs text-stone-500">
                            ₹{item.unitPrice} each · Dish {item.dishId}
                          </p>
                        </div>
                        <span className="font-bold text-[#064E36]">₹{item.lineTotal}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-stone-200 pt-3 text-base font-extrabold text-[#064E36]">
                    <span>Order Total</span>
                    <span>₹{selectedOrder.pricing.total}</span>
                  </div>
                </div>

                {/* Status History */}
                <div className="mt-6">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#064E36]">
                    Status History
                  </h3>
                  {selectedOrder.statusHistory.length === 0 ? (
                    <p className="mt-2 text-xs text-stone-500">No status history recorded.</p>
                  ) : (
                    <ol className="mt-2 space-y-2">
                      {selectedOrder.statusHistory.map((hist) => (
                        <li
                          key={hist.id}
                          className="flex items-start gap-2.5 rounded-xl border border-stone-100 bg-stone-50/70 px-3 py-2 text-xs"
                        >
                          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
                          <div>
                            <p className="font-bold text-[#064E36]">{hist.status}</p>
                            {hist.note && <p className="text-stone-600">{hist.note}</p>}
                            <p className="text-[11px] text-stone-400">
                              {new Date(hist.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {/* Actions */}
                <div className="mt-6 flex flex-wrap gap-2.5 border-t border-stone-100 pt-4">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void refreshOrderDetail(selectedOrder.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#064E36]/20 bg-white px-3.5 py-2 text-xs font-bold text-[#064E36] hover:bg-[#FFF4D9] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Track Order
                  </button>

                  {selectedOrder.nextSimulatedStatus && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleSimulate(selectedOrder.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                    >
                      Advance to {selectedOrder.nextSimulatedStatus}
                    </button>
                  )}

                  {selectedOrder.canCancel && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleCancel(selectedOrder.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel Order
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleReorder(selectedOrder.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7900] px-4 py-2 text-xs font-bold text-white hover:bg-[#E06B00] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reorder to Cart
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

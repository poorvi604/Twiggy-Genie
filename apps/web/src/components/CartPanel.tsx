"use client";

import { useEffect, useRef, useState } from "react";
import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  Package,
  X,
  ArrowRight,
  Store,
} from "lucide-react";
import { HIGH_VALUE_ORDER_THRESHOLD_INR } from "@twiggy/shared";
import type { CartData, OrderData, OrderPreviewData } from "@/types/ui";

interface CartPanelProps {
  cart: CartData | null;
  orders: OrderData[];
  preview: OrderPreviewData | null;
  loadingCart: boolean;
  actionBusy: boolean;
  commerceError: string | null;
  defaultAddress: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onUpdateItem: (dishId: string, quantity: number) => void;
  onClearCart: () => void;
  onPreviewOrder: (address: string) => void;
  onCancelPreview: () => void;
  onConfirmOrder: (previewId: string, highValueConfirmed: boolean) => void;
  onSimulateOrder: (orderId: string) => void;
  onCancelOrder: (orderId: string) => void;
}

export function resolveSyncedCartAddress(params: {
  currentAddress: string;
  prevDefaultAddress: string;
  nextDefaultAddress: string;
  addressDirty: boolean;
}): { address: string; addressDirty: boolean } {
  if (params.nextDefaultAddress !== params.prevDefaultAddress) {
    if (!params.addressDirty || params.nextDefaultAddress.trim().length > 0) {
      return { address: params.nextDefaultAddress, addressDirty: false };
    }
  }
  if (!params.addressDirty) {
    return { address: params.nextDefaultAddress, addressDirty: false };
  }
  return { address: params.currentAddress, addressDirty: true };
}

export function canSubmitCartPreview(address: string, actionBusy: boolean): boolean {
  return !actionBusy && address.trim().length >= 5;
}

export function CartPanel({
  cart,
  orders,
  preview,
  loadingCart,
  actionBusy,
  commerceError,
  defaultAddress,
  mobileOpen,
  onCloseMobile,
  onUpdateItem,
  onClearCart,
  onPreviewOrder,
  onCancelPreview,
  onConfirmOrder,
  onSimulateOrder,
  onCancelOrder,
}: CartPanelProps) {
  const [address, setAddress] = useState(defaultAddress);
  const [addressDirty, setAddressDirty] = useState(false);
  const prevDefaultRef = useRef(defaultAddress);
  const [highValueAck, setHighValueAck] = useState(false);

  useEffect(() => {
    const next = resolveSyncedCartAddress({
      currentAddress: address,
      prevDefaultAddress: prevDefaultRef.current,
      nextDefaultAddress: defaultAddress,
      addressDirty,
    });
    prevDefaultRef.current = defaultAddress;
    if (next.address !== address) {
      setAddress(next.address);
    }
    if (next.addressDirty !== addressDirty) {
      setAddressDirty(next.addressDirty);
    }
  }, [defaultAddress, addressDirty, address]);

  const panelBody = (
    <aside className="flex h-full w-full flex-col border-l border-stone-200 bg-white sm:w-96">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-4">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-5 w-5 text-orange-600" />
          <h2 className="text-base font-bold text-stone-900">Your Cart</h2>
          {cart && cart.itemCount > 0 && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-800">
              {cart.itemCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              disabled={actionBusy}
              className="text-xs font-medium text-stone-500 hover:text-rose-600 disabled:opacity-50"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close cart"
            className="rounded-lg p-1 text-stone-500 hover:bg-stone-100 xl:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {commerceError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {commerceError}
          </div>
        )}

        {loadingCart ? (
          <div className="space-y-3">
            <div className="h-16 animate-pulse rounded-xl bg-stone-100" />
            <div className="h-24 animate-pulse rounded-xl bg-stone-100" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 p-6 text-center">
            <ShoppingBag className="mx-auto h-8 w-8 text-stone-300" />
            <p className="mt-2 text-sm font-semibold text-stone-700">Your cart is empty</p>
            <p className="mt-1 text-xs text-stone-500">
              Ask Twiggy Genie to search restaurants and add dishes to your cart.
            </p>
          </div>
        ) : (
          <>
            {/* Restaurant Banner */}
            {cart.restaurant && (
              <div className="flex items-center justify-between rounded-xl bg-orange-50/80 px-3.5 py-2.5 ring-1 ring-orange-200/80">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
                    <Store className="h-4 w-4 shrink-0 text-orange-600" />
                    <span className="truncate">{cart.restaurant.name}</span>
                  </div>
                  <p className="text-[11px] text-stone-600">
                    {cart.restaurant.city} · {cart.restaurant.cuisine}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    cart.restaurant.isOpen
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {cart.restaurant.isOpen ? "Open" : "Closed"}
                </span>
              </div>
            )}

            {/* Cart Items */}
            <div className="space-y-2.5">
              {cart.items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-stone-200 bg-white p-3 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900">{item.name}</p>
                      <p className="text-[11px] text-stone-500">
                        ₹{item.unitPrice} each · {item.vegType}
                        {item.jainFriendly ? " · Jain" : ""}
                      </p>
                      {item.allergens.length > 0 && (
                        <p className="mt-0.5 text-[10px] font-medium text-amber-700">
                          Contains: {item.allergens.join(", ")}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateItem(item.dishId, 0)}
                      disabled={actionBusy}
                      aria-label={`Remove ${item.name}`}
                      className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50">
                      <button
                        type="button"
                        onClick={() => onUpdateItem(item.dishId, item.quantity - 1)}
                        disabled={actionBusy}
                        aria-label={`Decrease quantity of ${item.name}`}
                        className="px-2 py-1 text-stone-700 hover:bg-stone-200/60"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="px-2.5 text-xs font-bold text-stone-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateItem(item.dishId, item.quantity + 1)}
                        disabled={actionBusy}
                        aria-label={`Increase quantity of ${item.name}`}
                        className="px-2 py-1 text-stone-700 hover:bg-stone-200/60"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="text-sm font-bold text-stone-900">₹{item.lineTotal}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Conservative allergen warnings */}
            {cart.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                  Allergen Safety Notice
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {cart.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Authoritative Server-Side Price Breakdown */}
            <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Item Subtotal</span>
                <span>₹{cart.pricing.subtotal}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Taxes ({cart.pricing.taxRatePercent}%)</span>
                <span>₹{cart.pricing.taxes}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Delivery Charges</span>
                <span>₹{cart.pricing.deliveryCharges}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-stone-900">
                <span>Grand Total</span>
                <span>₹{cart.pricing.total}</span>
              </div>
            </div>

            {/* Preview & Confirmation Flow */}
            {!preview ? (
              <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-3">
                <label className="block text-[11px] font-semibold text-stone-700">
                  Delivery Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => {
                    setAddressDirty(true);
                    setAddress(e.target.value);
                  }}
                  className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs focus:border-orange-500 focus:outline-none"
                  placeholder="Enter delivery address..."
                />
                <button
                  type="button"
                  disabled={!canSubmitCartPreview(address, actionBusy)}
                  onClick={() => {
                    setHighValueAck(false);
                    onPreviewOrder(address.trim());
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  Preview Order <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border-2 border-orange-300 bg-orange-50/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-orange-800">
                    Confirm Order Preview
                  </span>
                  <button
                    type="button"
                    onClick={onCancelPreview}
                    className="text-[11px] font-medium text-stone-500 hover:text-stone-800"
                  >
                    Dismiss
                  </button>
                </div>
                <p className="text-xs text-stone-700">
                  Deliver to: <span className="font-semibold">{preview.deliveryAddress}</span>
                </p>
                <p className="text-xs font-bold text-stone-900">
                  Total to Pay: ₹{preview.pricing.total}
                </p>

                {preview.requiresHighValueConfirm && (
                  <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                    <input
                      type="checkbox"
                      checked={highValueAck}
                      onChange={(e) => setHighValueAck(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-orange-600"
                    />
                    <span>
                      <strong>High-value confirmation (&gt; ₹{HIGH_VALUE_ORDER_THRESHOLD_INR}):</strong>{" "}
                      I explicitly re-confirm placing this ₹{preview.pricing.total} order.
                    </span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={
                    actionBusy || (preview.requiresHighValueConfirm && !highValueAck)
                  }
                  onClick={() => onConfirmOrder(preview.previewId, highValueAck)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Confirm & Place Order
                </button>
              </div>
            )}
          </>
        )}

        {/* Recent Orders Tracker */}
        {orders.length > 0 && (
          <div className="border-t border-stone-200 pt-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500">
              <Package className="h-3.5 w-3.5 text-orange-600" />
              Your Orders ({orders.length})
            </div>
            <div className="space-y-2.5">
              {orders.slice(0, 4).map((order) => (
                <div
                  key={order.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-stone-700 truncate">
                      {order.id}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        order.status === "DELIVERED"
                          ? "bg-emerald-100 text-emerald-800"
                          : order.status === "CANCELLED"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-orange-100 text-orange-800"
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-stone-900">
                    {order.restaurant.name} · ₹{order.pricing.total}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {order.nextSimulatedStatus && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onSimulateOrder(order.id)}
                        className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-800 ring-1 ring-stone-200 hover:bg-stone-100"
                      >
                        Advance → {order.nextSimulatedStatus}
                      </button>
                    )}
                    {order.canCancel && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => onCancelOrder(order.id)}
                        className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop right panel */}
      <div className="hidden h-full xl:block">{panelBody}</div>

      {/* Mobile/tablet slide-over cart */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
          <div
            className="fixed inset-0 bg-stone-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full w-full max-w-sm">{panelBody}</div>
        </div>
      )}
    </>
  );
}

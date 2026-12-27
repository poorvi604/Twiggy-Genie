"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Leaf,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  ShieldAlert,
  ShoppingBag,
  User,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import type { UserProfile } from "@/lib/session";
import type { CartData, OrderData } from "@/types/ui";

export function DashboardClient({ user }: { user: UserProfile }) {
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [cart, setCart] = useState<CartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, cartRes] = await Promise.all([
        fetch("/api/orders", { cache: "no-store" }),
        fetch("/api/cart", { cache: "no-store" }),
      ]);

      const ordersJson = (await ordersRes.json()) as {
        data?: OrderData[];
        error?: { message?: string };
      };
      if (!ordersRes.ok) {
        throw new Error(ordersJson.error?.message ?? "Failed to load orders.");
      }

      const cartJson = (await cartRes.json()) as {
        data?: CartData;
        error?: { message?: string };
      };
      if (!cartRes.ok) {
        throw new Error(cartJson.error?.message ?? "Failed to load cart.");
      }

      setOrders(ordersJson.data ?? []);
      setCart(cartJson.data ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const allergySummary = user.allergiesUnknown
    ? "Skipped (UNKNOWN — treated conservatively)"
    : user.allergens.length > 0
      ? `Excluded: ${user.allergens.join(", ")}`
      : "Confirmed no known allergies";

  return (
    <div className="min-h-screen bg-[#FFFBF2] text-[#1C1917]">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Welcome Banner */}
        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-[#064E36]/15 bg-gradient-to-r from-[#064E36] to-[#086345] p-6 text-[#FFF4D9] shadow-sm sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#FFF4D9]/80">
              Customer Dashboard
            </p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
              Welcome back, {user.name}!
            </h1>
            <p className="mt-1 text-sm text-[#FFF4D9]/85">
              Good Food, with a Genie Touch! Your dietary &amp; allergy profile is automatically
              applied.
            </p>
          </div>
          <Link
            href="/chat"
            className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-[#FF7900] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#E06B00]"
          >
            <MessageSquare className="h-4 w-4" />
            Order Food with AI
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}

        {/* Summary Cards */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#064E36]/15 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#064E36]">
              <Package className="h-4 w-4 text-[#FF7900]" />
              Total Orders
            </div>
            <p className="mt-3 text-2xl font-extrabold text-[#064E36]">
              {loading ? "—" : orders.length}
            </p>
            <Link
              href="/orders"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A] hover:underline"
            >
              View Order History <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#064E36]/15 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#064E36]">
              <ShoppingBag className="h-4 w-4 text-[#FF7900]" />
              Live Cart
            </div>
            <p className="mt-3 text-2xl font-extrabold text-[#064E36]">
              {loading ? "—" : `${cart?.itemCount ?? 0} item(s)`}
            </p>
            <p className="mt-1 text-xs text-stone-600">
              Total: ₹{cart?.pricing?.total ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-[#064E36]/15 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#064E36]">
              <MapPin className="h-4 w-4 text-[#FF7900]" />
              Default Delivery
            </div>
            <p className="mt-3 truncate text-sm font-bold text-[#064E36]">
              {user.city ?? "City not set"}
            </p>
            <p className="mt-1 truncate text-xs text-stone-600">
              {user.address ?? "No default address saved"}
            </p>
            <Link
              href="/profile"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A] hover:underline"
            >
              Manage Addresses <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#064E36]/15 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#064E36]">
              <Leaf className="h-4 w-4 text-[#16A34A]" />
              Food Safety Profile
            </div>
            <p className="mt-3 text-sm font-bold capitalize text-[#064E36]">
              Diet: {user.diet === "egg" ? "Eggetarian" : user.diet ?? "Any"}
              {user.budget ? ` · ₹${user.budget}` : ""}
            </p>
            <p className="mt-1 flex items-start gap-1 text-xs text-stone-600">
              {user.allergiesUnknown && (
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              )}
              <span>{allergySummary}</span>
            </p>
            <Link
              href="/profile"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A] hover:underline"
            >
              Edit Preferences <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {/* Recent Orders */}
        <section className="mt-8 rounded-3xl border border-[#064E36]/15 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#064E36]">Recent Orders</h2>
            <Link
              href="/orders"
              className="text-xs font-bold text-[#FF7900] hover:underline"
            >
              View all orders
            </Link>
          </div>

          {loading ? (
            <div className="mt-6 flex items-center gap-2 text-sm text-stone-600">
              <Loader2 className="h-4 w-4 animate-spin text-[#064E36]" />
              Loading recent orders...
            </div>
          ) : orders.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-stone-200 bg-[#FFFBF2] p-6 text-center">
              <p className="text-sm font-semibold text-stone-700">
                You haven&apos;t placed any orders yet.
              </p>
              <Link
                href="/chat"
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#064E36] px-4 py-2 text-xs font-bold text-[#FFF4D9] hover:bg-[#053D2A]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Start Your First Order
              </Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {orders.slice(0, 5).map((order) => (
                <div
                  key={order.id}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="text-sm font-bold text-[#064E36]">
                      {order.restaurant.name}{" "}
                      <span className="text-xs font-normal text-stone-500">
                        ({order.restaurant.city})
                      </span>
                    </p>
                    <p className="text-xs text-stone-500">
                      {new Date(order.placedAt).toLocaleString()} · {order.items.length} item(s)
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-[#FFF4D9] px-3 py-1 text-xs font-bold text-[#064E36]">
                      {order.status}
                    </span>
                    <span className="text-sm font-extrabold text-[#064E36]">
                      ₹{order.pricing.total}
                    </span>
                    <Link
                      href={`/orders?orderId=${encodeURIComponent(order.id)}`}
                      className="rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-[#064E36] hover:bg-[#FFF4D9]"
                    >
                      Details
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Quick Links */}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Link
            href="/chat"
            className="flex items-center justify-between rounded-2xl border border-[#064E36]/15 bg-white p-4 text-sm font-bold text-[#064E36] transition hover:border-[#FF7900]"
          >
            <span className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#FF7900]" />
              Order Food / AI Chat
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/orders"
            className="flex items-center justify-between rounded-2xl border border-[#064E36]/15 bg-white p-4 text-sm font-bold text-[#064E36] transition hover:border-[#FF7900]"
          >
            <span className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#16A34A]" />
              My Orders &amp; Reorder
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/profile"
            className="flex items-center justify-between rounded-2xl border border-[#064E36]/15 bg-white p-4 text-sm font-bold text-[#064E36] transition hover:border-[#FF7900]"
          >
            <span className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#064E36]" />
              My Profile &amp; Addresses
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
    </div>
  );
}

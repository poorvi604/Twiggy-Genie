"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, LogOut, MessageSquare, Package, User } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/chat", label: "Order Food", icon: MessageSquare },
  { href: "/orders", label: "My Orders", icon: Package },
  { href: "/profile", label: "My Profile", icon: User },
] as const;

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.push("/login");
    router.refresh();
  };

  return (
    <header className="border-b border-[#064E36]/10 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/dashboard" aria-label="Twiggy Genie Dashboard">
          <BrandLogo variant="primary" showTagline />
        </Link>

        <nav className="flex flex-wrap items-center gap-1.5 text-xs font-semibold sm:text-sm">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 transition ${
                  active
                    ? "bg-[#064E36] text-[#FFF4D9]"
                    : "text-[#064E36] hover:bg-[#FFF4D9]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-stone-700 transition hover:bg-stone-100 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

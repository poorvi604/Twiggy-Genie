"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardList,
  Compass,
  Leaf,
  MapPin,
  Menu,
  MessageSquare,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Utensils,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

const SUPPORTED_LOCATIONS = [
  { city: "Bengaluru", state: "Karnataka" },
  { city: "Chennai", state: "Tamil Nadu" },
  { city: "Delhi", state: "Delhi" },
  { city: "Hyderabad", state: "Telangana" },
  { city: "Mumbai", state: "Maharashtra" },
  { city: "Pune", state: "Maharashtra" },
] as const;

const DIETARY_CATEGORIES = [
  {
    name: "Vegetarian",
    detail: "Pure vegetarian dishes verified against catalog metadata.",
  },
  {
    name: "Non-Vegetarian",
    detail: "Full catalog selection across meat, poultry, and seafood dishes.",
  },
  {
    name: "Jain",
    detail: "Strictly verified Jain-friendly vegetarian dishes only.",
  },
  {
    name: "Eggetarian",
    detail: "Vegetarian and egg-based dishes tailored to your preference.",
  },
] as const;

const CUISINE_CATEGORIES = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Seafood",
  "Desserts",
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Tell Twiggy Genie what you want",
    description: "Describe your cravings, city, budget, spice level, or dietary needs in plain English.",
  },
  {
    step: "02",
    title: "Discover restaurants and suitable dishes",
    description: "The assistant queries the Commerce API via MCP tools while filtering out unsafe items.",
  },
  {
    step: "03",
    title: "Add dishes to your live cart",
    description: "Pick dishes in chat or adjust quantities anytime in the real-time shopping cart.",
  },
  {
    step: "04",
    title: "Review your order",
    description: "Generate an authoritative server-side order preview with itemized totals and safety checks.",
  },
  {
    step: "05",
    title: "Confirm your order",
    description: "Orders are placed only after your explicit confirmation (and second confirmation above ₹2,000).",
  },
  {
    step: "06",
    title: "Track your order",
    description: "Follow live order status progression or cancel eligible orders directly in chat or the cart panel.",
  },
] as const;

const FEATURES = [
  {
    icon: Bot,
    title: "AI-Powered Food Discovery",
    description: "Groq-powered natural-language understanding connected to 120 restaurants and 3,000 dishes.",
  },
  {
    icon: MessageSquare,
    title: "Natural-Language Ordering",
    description: "Multi-turn conversations with clarifying questions and visible MCP tool activity cards.",
  },
  {
    icon: Leaf,
    title: "Multiple Dietary Preferences",
    description: "Backend-enforced Vegetarian, Non-Vegetarian, Jain, and Eggetarian filtering.",
  },
  {
    icon: ShieldCheck,
    title: "Allergy-Aware Food Selection",
    description: "Conservative allergen screening across dairy, egg, gluten, peanut, shellfish, soy, and tree nuts.",
  },
  {
    icon: ShoppingBag,
    title: "Live Cart Updates",
    description: "Server-calculated subtotals, edits, and single-restaurant consistency checks.",
  },
  {
    icon: ClipboardList,
    title: "Order History, Tracking & Cancellation",
    description: "Track order status progression and cancel eligible orders before preparation.",
  },
] as const;

export function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [locationInput, setLocationInput] = useState("");

  const trimmedLocation = locationInput.trim().toLowerCase();
  const matchedLocation = trimmedLocation
    ? SUPPORTED_LOCATIONS.find(
        (loc) =>
          loc.city.toLowerCase() === trimmedLocation ||
          loc.state.toLowerCase() === trimmedLocation
      )
    : null;

  return (
    <div id="home" className="min-h-screen bg-[#FFFBF2] text-[#1C1917]">
      {/* Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#064E36]/10 bg-[#FFFBF2]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="#home" aria-label="Twiggy Genie Home">
            <BrandLogo variant="primary" showTagline />
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-[#064E36] md:flex">
            <a href="#home" className="transition hover:text-[#FF7900]">
              Home
            </a>
            <a href="#how-it-works" className="transition hover:text-[#FF7900]">
              How It Works
            </a>
            <a href="#features" className="transition hover:text-[#FF7900]">
              Features
            </a>
            <a href="#locations" className="transition hover:text-[#FF7900]">
              Service Locations
            </a>
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <Link
              href="/login"
              className="rounded-xl px-4 py-2 text-sm font-semibold text-[#064E36] transition hover:bg-[#FFF4D9]"
            >
              Login
            </Link>
            <Link
              href="/signup"
              className="rounded-xl bg-[#064E36] px-4 py-2 text-sm font-semibold text-[#FFF4D9] shadow-xs transition hover:bg-[#053D2A]"
            >
              Sign Up
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="rounded-xl p-2 text-[#064E36] hover:bg-[#FFF4D9] md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#064E36]/10 bg-white px-4 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm font-semibold text-[#064E36]">
              <a href="#home" onClick={() => setMobileMenuOpen(false)}>
                Home
              </a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>
                How It Works
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)}>
                Features
              </a>
              <a href="#locations" onClick={() => setMobileMenuOpen(false)}>
                Service Locations
              </a>
              <div className="mt-2 flex gap-2">
                <Link
                  href="/login"
                  className="flex-1 rounded-xl border border-[#064E36]/20 px-3 py-2 text-center text-[#064E36]"
                >
                  Login
                </Link>
                <Link
                  href="/signup"
                  className="flex-1 rounded-xl bg-[#064E36] px-3 py-2 text-center text-[#FFF4D9]"
                >
                  Sign Up
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-[#064E36]/10 bg-gradient-to-b from-[#FFF4D9]/70 to-[#FFFBF2] py-16 sm:py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#16A34A]/30 bg-white px-3.5 py-1.5 text-xs font-bold text-[#064E36] shadow-xs">
              <Sparkles className="h-3.5 w-3.5 text-[#FF7900]" />
              Good Food, with a Genie Touch!
            </div>

            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-[#064E36] sm:text-5xl">
              Your Food Cravings, Our Genie Magic!
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-stone-700 sm:text-lg">
              Discover restaurants, explore menus and order your favourite food through natural
              conversations with your AI-powered food assistant.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/chat"
                className="inline-flex items-center gap-2 rounded-2xl bg-[#FF7900] px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#E06B00]"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#features"
                className="inline-flex items-center gap-2 rounded-2xl border border-[#064E36]/25 bg-white px-6 py-3.5 text-sm font-bold text-[#064E36] transition hover:bg-[#FFF4D9]"
              >
                Explore Features
              </a>
            </div>
          </div>

          {/* Illustrative Genie + Live Order Preview Card */}
          <div className="rounded-3xl border border-[#064E36]/15 bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-stone-100 pb-4">
              <BrandLogo variant="primary" />
              <span className="rounded-full bg-[#16A34A]/15 px-3 py-1 text-xs font-bold text-[#064E36]">
                MCP Connected
              </span>
            </div>

            <div className="mt-5 space-y-3 text-sm">
              <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-[#064E36] px-4 py-3 text-[#FFF4D9]">
                Find spicy vegetarian food under ₹300 in Bengaluru.
              </div>
              <div className="rounded-2xl border border-[#16A34A]/25 bg-[#FFF4D9]/50 p-3 text-xs text-[#064E36]">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
                  MCP Tools Executed: search_restaurants · get_menu
                </div>
                <p className="mt-1 text-stone-700">
                  Verified vegetarian dishes under ₹300 with server-side dietary &amp; allergen checks.
                </p>
              </div>
              <div className="max-w-[90%] rounded-2xl rounded-tl-sm border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800">
                Found open vegetarian restaurants in Bengaluru. Would you like me to add an item to
                your cart and prepare an order preview?
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#FF7900]">
            AI + MCP Commerce Workflow
          </p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#064E36]">
            How Twiggy Genie Works
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-stone-600 sm:text-base">
            Twiggy Genie connects Groq AI reasoning to our Commerce API over authenticated Model
            Context Protocol (MCP) tools so every search, cart edit, preview, and confirmed order
            is verified on the server.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-[#064E36]/10 bg-white p-6 shadow-xs transition hover:border-[#FF7900]/40"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF4D9] text-xs font-extrabold text-[#064E36]">
                {item.step}
              </span>
              <h3 className="mt-4 text-base font-bold text-[#064E36]">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-y border-[#064E36]/10 bg-[#FFF4D9]/55 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-[#16A34A]">
              Built for Safety &amp; Speed
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#064E36]">
              Everything You Need for Conversational Ordering
            </h2>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="rounded-2xl border border-[#064E36]/10 bg-white p-6 shadow-xs"
                >
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#064E36] text-[#FFF4D9]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#064E36]">{feat.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-stone-600">{feat.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Supported Locations */}
      <section id="locations" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#FF7900]">
              Verified Service Coverage
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#064E36]">
              6 Supported Cities Across India
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-stone-600 sm:text-base">
              Twiggy Genie serves 120 restaurants and 3,000 dishes across these verified cities.
              Service is not currently available outside these locations.
            </p>

            {/* City Availability Checker */}
            <div className="mt-6 rounded-2xl border border-[#064E36]/15 bg-white p-4">
              <label
                htmlFor="city-checker"
                className="block text-xs font-bold uppercase tracking-wide text-[#064E36]"
              >
                Check Service Availability
              </label>
              <div className="mt-2 flex items-center gap-2">
                <Compass className="h-4 w-4 shrink-0 text-[#FF7900]" />
                <input
                  id="city-checker"
                  type="text"
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder="Enter city name (e.g., Bengaluru, Mumbai)..."
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                />
              </div>
              {trimmedLocation && (
                <p
                  className={`mt-2.5 text-xs font-semibold ${
                    matchedLocation ? "text-[#16A34A]" : "text-amber-700"
                  }`}
                >
                  {matchedLocation
                    ? `Service is available in ${matchedLocation.city}, ${matchedLocation.state}.`
                    : `Service is not currently available in "${locationInput.trim()}". Please choose one of the 6 supported cities.`}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SUPPORTED_LOCATIONS.map((loc) => (
              <div
                key={loc.city}
                className="flex items-center gap-3 rounded-2xl border border-[#064E36]/12 bg-white p-4 shadow-xs"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF4D9] text-[#FF7900]">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#064E36]">{loc.city}</p>
                  <p className="text-xs text-stone-500">{loc.state}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Food Categories (Dietary & Cuisines from Dataset) */}
      <section className="border-t border-[#064E36]/10 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-[#16A34A]">
              Catalog Coverage
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#064E36]">
              Dietary Options &amp; Cuisines
            </h2>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {DIETARY_CATEGORIES.map((diet) => (
              <div
                key={diet.name}
                className="rounded-2xl border border-[#16A34A]/20 bg-[#FFFBF2] p-5"
              >
                <p className="text-sm font-extrabold text-[#064E36]">{diet.name}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{diet.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap gap-2.5">
            {CUISINE_CATEGORIES.map((cuisine) => (
              <span
                key={cuisine}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#064E36]/15 bg-[#FFF4D9]/70 px-4 py-2 text-xs font-bold text-[#064E36]"
              >
                <Utensils className="h-3.5 w-3.5 text-[#FF7900]" />
                {cuisine}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA & Footer */}
      <footer className="bg-[#064E36] text-[#FFF4D9]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex flex-col justify-between gap-6 border-b border-[#FFF4D9]/15 pb-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-extrabold">Ready to order with Twiggy Genie?</h2>
              <p className="mt-1 text-sm text-[#FFF4D9]/80">
                Good Food, with a Genie Touch! Start chatting or sign in to continue.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/chat"
                className="rounded-xl bg-[#FF7900] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#E06B00]"
              >
                Get Started
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-[#FFF4D9]/30 px-5 py-2.5 text-sm font-bold text-[#FFF4D9] transition hover:bg-[#FFF4D9]/10"
              >
                Login
              </Link>
              <Link
                href="/signup"
                className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#15803D]"
              >
                Sign Up
              </Link>
            </div>
          </div>

          <div className="mt-8 grid gap-8 text-xs text-[#FFF4D9]/80 sm:grid-cols-3">
            <div>
              <p className="font-bold text-white">About Twiggy Genie</p>
              <p className="mt-2 leading-relaxed">
                AI-powered food ordering built with Next.js, Groq, Express Commerce API, Neon
                PostgreSQL, and authenticated Streamable HTTP MCP tools.
              </p>
            </div>
            <div>
              <p className="font-bold text-white">Available Locations</p>
              <p className="mt-2 leading-relaxed">
                {SUPPORTED_LOCATIONS.map((l) => l.city).join(" · ")}
              </p>
            </div>
            <div>
              <p className="font-bold text-white">Quick Links</p>
              <div className="mt-2 flex flex-col gap-1.5">
                <Link href="/chat" className="hover:text-white">
                  AI Ordering Chat
                </Link>
                <Link href="/login" className="hover:text-white">
                  Customer Login
                </Link>
                <Link href="/signup" className="hover:text-white">
                  Create Account
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

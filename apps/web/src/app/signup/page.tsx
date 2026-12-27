"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

const SUPPORTED_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

const DIET_OPTIONS = [
  { value: "", label: "Skip dietary preference" },
  { value: "veg", label: "Vegetarian" },
  { value: "nonveg", label: "Non-Vegetarian" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "jain", label: "Jain" },
] as const;

const SUPPORTED_ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "tree_nut",
  "fish",
] as const;

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<string>("");
  const [allergiesSkipped, setAllergiesSkipped] = useState(true);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergiesSkipped(false);
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError("Full name must be at least 2 characters.");
      return;
    }
    const normalizedPhone = phone.trim().replace(/[\s()-]/g, "");
    if (!/^\+?\d{10,15}$/.test(normalizedPhone)) {
      setError("Please enter a valid 10 to 15 digit phone number.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (address.trim().length < 5) {
      setError("Delivery address must be at least 5 characters.");
      return;
    }

    const parsedBudget = budget.trim() ? Number(budget.trim()) : null;
    if (parsedBudget !== null && (!Number.isInteger(parsedBudget) || parsedBudget <= 0)) {
      setError("Budget must be a positive whole number in INR.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: normalizedPhone,
          password,
          address: address.trim(),
          city,
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(diet ? { diet } : {}),
          allergiesSkipped,
          allergens: allergiesSkipped ? [] : allergens,
          ...(parsedBudget !== null ? { budget: parsedBudget } : {}),
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setError(json?.error?.message ?? "Unable to create customer account.");
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FFFBF2] px-4 py-10">
      <div className="w-full max-w-xl rounded-3xl border border-[#064E36]/15 bg-white p-8 shadow-sm">
        <div className="flex justify-center">
          <Link href="/" aria-label="Twiggy Genie Home">
            <BrandLogo variant="primary" showTagline />
          </Link>
        </div>

        <h1 className="mt-6 text-center text-2xl font-extrabold text-[#064E36]">
          Create Customer Account
        </h1>
        <p className="mt-1.5 text-center text-sm text-stone-600">
          Set your delivery details and optional food &amp; allergy preferences.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="signup-name" className="block text-xs font-bold text-[#064E36]">
                Full Name *
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#064E36]"
                required
              />
            </div>

            <div>
              <label htmlFor="signup-phone" className="block text-xs font-bold text-[#064E36]">
                Phone Number *
              </label>
              <input
                id="signup-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#064E36]"
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="signup-email" className="block text-xs font-bold text-[#064E36]">
                Email (Optional)
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#064E36]"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-xs font-bold text-[#064E36]">
                Password * (min 8 chars)
              </label>
              <div className="relative mt-1">
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-xl border border-stone-300 py-2.5 pl-3.5 pr-10 text-sm outline-none focus:border-[#064E36]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-500 hover:bg-stone-100"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="signup-city" className="block text-xs font-bold text-[#064E36]">
                City *
              </label>
              <select
                id="signup-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-[#064E36]"
              >
                {SUPPORTED_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="signup-address" className="block text-xs font-bold text-[#064E36]">
                Delivery Address *
              </label>
              <input
                id="signup-address"
                type="text"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="12 MG Road, Bengaluru"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#064E36]"
                required
              />
            </div>
          </div>

          {/* Optional Preferences */}
          <div className="rounded-2xl border border-[#064E36]/10 bg-[#FFFBF2] p-4">
            <p className="text-xs font-extrabold uppercase tracking-wide text-[#064E36]">
              Optional Food &amp; Allergy Preferences
            </p>

            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="signup-diet" className="block text-xs font-bold text-stone-700">
                  Food Preference
                </label>
                <select
                  id="signup-diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                >
                  {DIET_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="signup-budget" className="block text-xs font-bold text-stone-700">
                  Budget Preference (₹ INR)
                </label>
                <input
                  id="signup-budget"
                  type="number"
                  min={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="e.g., 500"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                />
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-700">Allergies</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#064E36]">
                  <input
                    type="checkbox"
                    checked={allergiesSkipped}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAllergiesSkipped(next);
                      if (next) setAllergens([]);
                    }}
                    className="accent-[#064E36]"
                  />
                  Skip allergy selection (treat as unknown)
                </label>
              </div>

              <div className="mt-2 flex flex-wrap gap-2">
                {SUPPORTED_ALLERGENS.map((a) => {
                  const active = !allergiesSkipped && allergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                        active
                          ? "bg-[#064E36] text-[#FFF4D9]"
                          : "border border-stone-300 bg-white text-stone-700 hover:border-[#064E36]"
                      }`}
                    >
                      {a.replace("_", " ")}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#064E36] px-4 py-3 text-sm font-bold text-[#FFF4D9] shadow-xs transition hover:bg-[#053D2A] disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <div className="mt-6 flex flex-col items-center gap-2 text-xs">
          <p className="text-stone-600">
            Already have an account?{" "}
            <Link href="/login" className="font-bold text-[#064E36] hover:text-[#FF7900]">
              Login
            </Link>
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 pt-1 font-semibold text-stone-500 hover:text-[#064E36]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
        </div>
      </div>
    </main>
  );
}

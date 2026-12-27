"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedId = identifier.trim();
    if (!trimmedId) {
      setError("Please enter your phone number or email.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: trimmedId, password }),
      });

      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        setError(json?.error?.message ?? "Invalid phone/email or password.");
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
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FFFBF2] px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-[#064E36]/15 bg-white p-8 shadow-sm">
        <div className="flex justify-center">
          <Link href="/" aria-label="Twiggy Genie Home">
            <BrandLogo variant="primary" showTagline />
          </Link>
        </div>

        <h1 className="mt-6 text-center text-2xl font-extrabold text-[#064E36]">
          Customer Login
        </h1>
        <p className="mt-1.5 text-center text-sm text-stone-600">
          Sign in with your phone number or email to continue ordering.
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
          <div>
            <label htmlFor="login-identifier" className="block text-xs font-bold text-[#064E36]">
              Phone Number or Email
            </label>
            <input
              id="login-identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g., 9876543210 or you@example.com"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#064E36]"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-bold text-[#064E36]">
              Password
            </label>
            <div className="relative mt-1">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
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

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF7900] px-4 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#E06B00] disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            {loading ? "Signing in..." : "Login"}
          </button>
        </form>

        <div className="mt-6 flex flex-col items-center gap-2 text-xs">
          <p className="text-stone-600">
            New to Twiggy Genie?{" "}
            <Link href="/signup" className="font-bold text-[#064E36] hover:text-[#FF7900]">
              Create an account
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

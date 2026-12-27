"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Loader2,
  LogOut,
  MapPin,
  Plus,
  Save,
  Star,
  Trash2,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import type { UserProfile } from "@/lib/session";

const SUPPORTED_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

const DIET_OPTIONS = [
  { value: "", label: "No preference" },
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

interface AddressItem {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  isDefault: boolean;
}

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [addressBusy, setAddressBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Profile fields
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [diet, setDiet] = useState("");
  const [budget, setBudget] = useState("");
  const [allergyMode, setAllergyMode] = useState<"unknown" | "none" | "selected">("unknown");
  const [allergens, setAllergens] = useState<string[]>([]);

  // Addresses
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addrLabel, setAddrLabel] = useState("Home");
  const [addrLine, setAddrLine] = useState("");
  const [addrCity, setAddrCity] = useState<string>("Bengaluru");
  const [addrDefault, setAddrDefault] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, addrRes] = await Promise.all([
        fetch("/api/profile", { cache: "no-store" }),
        fetch("/api/me/addresses", { cache: "no-store" }),
      ]);
      const profJson = (await profRes.json()) as {
        data?: UserProfile;
        error?: { message?: string };
      };
      if (!profRes.ok || !profJson.data) {
        throw new Error(profJson.error?.message ?? "Failed to load profile.");
      }

      const p = profJson.data;
      setName(p.name ?? "");
      setPhone(p.phone ?? "");
      setEmail(p.email ?? "");
      setCity(p.city ?? "");
      setDiet(p.diet === "egg" ? "eggetarian" : p.diet ?? "");
      setBudget(p.budget ? String(p.budget) : "");
      if (p.allergiesUnknown) {
        setAllergyMode("unknown");
        setAllergens([]);
      } else if (p.allergens.length === 0) {
        setAllergyMode("none");
        setAllergens([]);
      } else {
        setAllergyMode("selected");
        setAllergens(p.allergens);
      }

      if (addrRes.ok) {
        const addrJson = (await addrRes.json()) as { data?: AddressItem[] };
        setAddresses(addrJson.data ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleAllergen = (a: string) => {
    setAllergyMode("selected");
    setAllergens((prev) => {
      const next = prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a];
      if (next.length === 0) setAllergyMode("none");
      return next;
    });
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (name.trim().length < 2) {
      setError("Full name must be at least 2 characters.");
      return;
    }

    const parsedBudget = budget.trim() ? Number(budget.trim()) : null;
    if (parsedBudget !== null && (!Number.isInteger(parsedBudget) || parsedBudget <= 0)) {
      setError("Budget must be a positive whole number in INR.");
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
          city: city || null,
          diet: diet || null,
          allergiesSkipped: allergyMode === "unknown",
          allergens: allergyMode === "selected" ? allergens : [],
          budget: parsedBudget,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Failed to update profile.");
      }
      setSuccess("Profile preferences saved to your account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const resetAddressForm = () => {
    setEditingAddressId(null);
    setAddrLabel("Home");
    setAddrLine("");
    setAddrCity(city || "Bengaluru");
    setAddrDefault(false);
  };

  const handleSaveAddress = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (addrLine.trim().length < 5) {
      setError("Address must be at least 5 characters.");
      return;
    }

    setAddressBusy(true);
    try {
      const url = editingAddressId
        ? `/api/me/addresses/${encodeURIComponent(editingAddressId)}`
        : "/api/me/addresses";
      const method = editingAddressId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: addrLabel.trim() || "Home",
          addressLine: addrLine.trim(),
          city: addrCity,
          isDefault: addrDefault,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to save address.");

      resetAddressForm();
      await loadData();
      setSuccess("Delivery address book updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save address.");
    } finally {
      setAddressBusy(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    setAddressBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/me/addresses/${encodeURIComponent(id)}/default`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to set default address.");
      await loadData();
      setSuccess("Default delivery address updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set default address.");
    } finally {
      setAddressBusy(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    setAddressBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/me/addresses/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to delete address.");
      if (editingAddressId === id) resetAddressForm();
      await loadData();
      setSuccess("Address removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete address.");
    } finally {
      setAddressBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[#FFFBF2] text-[#1C1917]">
      <header className="border-b border-[#064E36]/10 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/">
            <BrandLogo variant="primary" showTagline />
          </Link>
          <div className="flex items-center gap-3 text-sm font-semibold">
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF4D9] px-3.5 py-2 text-[#064E36] hover:bg-[#FFE9B8]"
            >
              <ArrowLeft className="h-4 w-4" />
              AI Ordering Chat
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-stone-700 hover:bg-stone-100"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-extrabold text-[#064E36]">My Profile &amp; Preferences</h1>
        <p className="mt-1 text-sm text-stone-600">
          Your saved dietary, allergy, budget, and default delivery address settings persist in the
          database.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}
        {success && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#16A34A]/30 bg-[#16A34A]/10 px-4 py-3 text-xs font-semibold text-[#064E36]">
            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
            {success}
          </div>
        )}

        {loading ? (
          <div className="mt-10 flex items-center gap-2 text-sm font-semibold text-[#064E36]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading your profile...
          </div>
        ) : (
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            {/* Left: Profile & Dietary/Allergy Preferences */}
            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="space-y-4 rounded-3xl border border-[#064E36]/15 bg-white p-6 shadow-xs"
            >
              <h2 className="text-lg font-extrabold text-[#064E36]">Personal &amp; Food Safety</h2>

              <div>
                <label className="block text-xs font-bold text-[#064E36]">Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-[#064E36]"
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#064E36]">Phone Number</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-[#064E36]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#064E36]">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-[#064E36]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-[#064E36]">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                  >
                    <option value="">Any supported city</option>
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#064E36]">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                  >
                    {DIET_OPTIONS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#064E36]">Budget (₹)</label>
                  <input
                    type="number"
                    min={1}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="e.g. 500"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#064E36]"
                  />
                </div>
              </div>

              {/* Explicit 3-state allergy status */}
              <div className="rounded-2xl border border-[#064E36]/10 bg-[#FFFBF2] p-4">
                <p className="text-xs font-extrabold text-[#064E36]">Allergy Status</p>
                <div className="mt-2 flex flex-col gap-1.5 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="allergyMode"
                      checked={allergyMode === "unknown"}
                      onChange={() => {
                        setAllergyMode("unknown");
                        setAllergens([]);
                      }}
                    />
                    <span>
                      <strong>Skipped / Unknown</strong> (treat allergen safety conservatively)
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="allergyMode"
                      checked={allergyMode === "none"}
                      onChange={() => {
                        setAllergyMode("none");
                        setAllergens([]);
                      }}
                    />
                    <span>Confirmed no known food allergies</span>
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="radio"
                      name="allergyMode"
                      checked={allergyMode === "selected"}
                      onChange={() => setAllergyMode("selected")}
                    />
                    <span>Exclude selected allergens below</span>
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {SUPPORTED_ALLERGENS.map((a) => {
                    const active = allergyMode === "selected" && allergens.includes(a);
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

              <button
                type="submit"
                disabled={savingProfile}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF7900] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#E06B00] disabled:opacity-60"
              >
                {savingProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {savingProfile ? "Saving..." : "Save Profile"}
              </button>
            </form>

            {/* Right: Address Book */}
            <div className="space-y-4 rounded-3xl border border-[#064E36]/15 bg-white p-6 shadow-xs">
              <h2 className="text-lg font-extrabold text-[#064E36]">Saved Delivery Addresses</h2>

              {addresses.length === 0 ? (
                <p className="rounded-xl border border-dashed border-stone-200 p-4 text-xs text-stone-500">
                  No saved addresses yet. Add a delivery address below.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {addresses.map((addr) => (
                    <div
                      key={addr.id}
                      className={`rounded-2xl border p-3.5 text-xs ${
                        addr.isDefault
                          ? "border-[#16A34A] bg-[#16A34A]/5"
                          : "border-stone-200 bg-stone-50/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <MapPin className="h-3.5 w-3.5 text-[#FF7900]" />
                            <span className="font-bold text-[#064E36]">{addr.label}</span>
                            {addr.isDefault && (
                              <span className="rounded-full bg-[#16A34A] px-2 py-0.5 text-[10px] font-bold text-white">
                                Default
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-stone-700">{addr.addressLine}</p>
                          <p className="text-stone-500">{addr.city}</p>
                        </div>

                        <div className="flex items-center gap-1">
                          {!addr.isDefault && (
                            <button
                              type="button"
                              disabled={addressBusy}
                              onClick={() => void handleSetDefault(addr.id)}
                              title="Set as default"
                              className="rounded-lg border border-stone-200 bg-white p-1.5 text-stone-600 hover:text-[#16A34A]"
                            >
                              <Star className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={addressBusy}
                            onClick={() => {
                              setEditingAddressId(addr.id);
                              setAddrLabel(addr.label);
                              setAddrLine(addr.addressLine);
                              setAddrCity(addr.city);
                              setAddrDefault(addr.isDefault);
                            }}
                            title="Edit address"
                            className="rounded-lg border border-stone-200 bg-white p-1.5 text-stone-600 hover:text-[#064E36]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={addressBusy}
                            onClick={() => void handleDeleteAddress(addr.id)}
                            title="Delete address"
                            className="rounded-lg border border-stone-200 bg-white p-1.5 text-stone-600 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => void handleSaveAddress(e)}
                className="space-y-3 border-t border-stone-100 pt-4"
              >
                <p className="text-xs font-extrabold text-[#064E36]">
                  {editingAddressId ? "Edit Address" : "Add New Address"}
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">Label</label>
                    <input
                      type="text"
                      value={addrLabel}
                      onChange={(e) => setAddrLabel(e.target.value)}
                      placeholder="Home / Work"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">City</label>
                    <select
                      value={addrCity}
                      onChange={(e) => setAddrCity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    >
                      {SUPPORTED_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Street / Delivery Address
                  </label>
                  <input
                    type="text"
                    value={addrLine}
                    onChange={(e) => setAddrLine(e.target.value)}
                    placeholder="12 MG Road, Indiranagar"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                    required
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700">
                  <input
                    type="checkbox"
                    checked={addrDefault}
                    onChange={(e) => setAddrDefault(e.target.checked)}
                    className="accent-[#064E36]"
                  />
                  Set as default delivery address
                </label>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={addressBusy}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#064E36] px-4 py-2.5 text-xs font-bold text-[#FFF4D9] hover:bg-[#053D2A] disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" />
                    {editingAddressId ? "Update Address" : "Add Address"}
                  </button>
                  {editingAddressId && (
                    <button
                      type="button"
                      onClick={resetAddressForm}
                      className="rounded-xl border border-stone-300 px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

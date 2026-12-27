"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { UserProfile } from "@/lib/session";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "dairy", "gluten", "soy", "egg", "shellfish", "tree_nut", "fish"];

interface ProfileModalProps {
  profile: UserProfile | null;
  open: boolean;
  onClose: () => void;
  onSave: (updates: {
    city?: string | null;
    diet?: "veg" | "jain" | "eggetarian" | "nonveg" | null;
    allergens?: string[];
    allergiesSkipped?: boolean;
    address?: string | null;
  }) => Promise<boolean>;
}

export function ProfileModal({ profile, open, onClose, onSave }: ProfileModalProps) {
  const [city, setCity] = useState(profile?.city ?? "");
  const [diet, setDiet] = useState<string>(
    profile?.diet === "egg" ? "eggetarian" : profile?.diet ?? "nonveg"
  );
  const [allergens, setAllergens] = useState<string[]>(profile?.allergens ?? []);
  const [address, setAddress] = useState(profile?.address ?? "");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async () => {
    setSaving(true);
    const ok = await onSave({
      city: city || null,
      diet: (diet as "veg" | "jain" | "eggetarian" | "nonveg") || null,
      allergens,
      allergiesSkipped: false,
      address: address.trim().length >= 5 ? address.trim() : null,
    });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <h3 className="text-base font-bold text-stone-900">Dietary & Delivery Preferences</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          <div>
            <label className="block text-xs font-semibold text-stone-700">Preferred City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="">Any city</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700">Dietary Type</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="nonveg">Non-Veg (All)</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700">Allergens to Exclude</label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => {
                const selected = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      selected
                        ? "bg-orange-600 text-white"
                        : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                    }`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700">
              Default Delivery Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 12 MG Road, Bengaluru"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Preferences"}
          </button>
        </div>
      </div>
    </div>
  );
}

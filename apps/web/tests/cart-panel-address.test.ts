import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CartPanel,
  canSubmitCartPreview,
  resolveSyncedCartAddress,
} from "../src/components/CartPanel";
import type { CartData } from "../src/types/ui";

// Vitest runs without Next.js's automatic JSX runtime transform
(globalThis as { React?: typeof React }).React = React;

const sampleCart: CartData = {
  id: "cart_1",
  version: 1,
  restaurant: {
    id: "R073",
    name: "Tadka Cafe 73",
    city: "Delhi",
    cuisine: "North Indian",
    isOpen: true,
    openHours: "09:00-23:00",
  },
  items: [
    {
      id: "ci_1",
      dishId: "D0001",
      name: "Paneer Tikka",
      vegType: "veg",
      jainFriendly: false,
      spiceLevel: 3,
      allergens: ["dairy"],
      unitPrice: 250,
      prepMinutes: 15,
      quantity: 1,
      lineTotal: 250,
    },
  ],
  itemCount: 1,
  pricing: {
    subtotal: 250,
    taxRatePercent: 0,
    taxes: 0,
    deliveryCharges: 0,
    total: 250,
    currency: "INR",
  },
  warnings: [],
};

describe("CartPanel delivery address synchronization", () => {
  it("A. initializes with empty defaultAddress without any hardcoded demo fallback", () => {
    const html = renderToStaticMarkup(
      React.createElement(CartPanel, {
        cart: sampleCart,
        orders: [],
        preview: null,
        loadingCart: false,
        actionBusy: false,
        commerceError: null,
        defaultAddress: "",
        mobileOpen: false,
        onCloseMobile: () => {},
        onUpdateItem: () => {},
        onClearCart: () => {},
        onPreviewOrder: () => {},
        onCancelPreview: () => {},
        onConfirmOrder: () => {},
        onSimulateOrder: () => {},
        onCancelOrder: () => {},
      })
    );

    expect(html).not.toContain("12 MG Road, Bengaluru");
    expect(html).toContain('placeholder="Enter delivery address..."');
    expect(html).toContain('value=""');
  });

  it("B. syncs when profile loads with 'Laxmi Nagar near metro station'", () => {
    const synced = resolveSyncedCartAddress({
      currentAddress: "",
      prevDefaultAddress: "",
      nextDefaultAddress: "Laxmi Nagar near metro station",
      addressDirty: false,
    });
    expect(synced).toEqual({
      address: "Laxmi Nagar near metro station",
      addressDirty: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(CartPanel, {
        cart: sampleCart,
        orders: [],
        preview: null,
        loadingCart: false,
        actionBusy: false,
        commerceError: null,
        defaultAddress: "Laxmi Nagar near metro station",
        mobileOpen: false,
        onCloseMobile: () => {},
        onUpdateItem: () => {},
        onClearCart: () => {},
        onPreviewOrder: () => {},
        onCancelPreview: () => {},
        onConfirmOrder: () => {},
        onSimulateOrder: () => {},
        onCancelOrder: () => {},
      })
    );
    expect(html).toContain('value="Laxmi Nagar near metro station"');
  });

  it("C. updates displayed address when saved defaultAddress changes after a profile update", () => {
    const synced = resolveSyncedCartAddress({
      currentAddress: "Laxmi Nagar near metro station",
      prevDefaultAddress: "Laxmi Nagar near metro station",
      nextDefaultAddress: "22 Connaught Place, New Delhi",
      addressDirty: false,
    });
    expect(synced).toEqual({
      address: "22 Connaught Place, New Delhi",
      addressDirty: false,
    });

    // Even if user previously edited cart address, updating saved profile default syncs cleanly
    const syncedAfterProfileSave = resolveSyncedCartAddress({
      currentAddress: "Temporary Office Address",
      prevDefaultAddress: "Laxmi Nagar near metro station",
      nextDefaultAddress: "22 Connaught Place, New Delhi",
      addressDirty: true,
    });
    expect(syncedAfterProfileSave).toEqual({
      address: "22 Connaught Place, New Delhi",
      addressDirty: false,
    });
  });

  it("D. preserves manually edited cart address across unrelated re-renders", () => {
    const preserved = resolveSyncedCartAddress({
      currentAddress: "Custom Dropoff 99, Delhi",
      prevDefaultAddress: "Laxmi Nagar near metro station",
      nextDefaultAddress: "Laxmi Nagar near metro station",
      addressDirty: true,
    });
    expect(preserved).toEqual({
      address: "Custom Dropoff 99, Delhi",
      addressDirty: true,
    });
  });

  it("E & F. disables Preview when address is empty or < 5 chars and enables for valid address", () => {
    expect(canSubmitCartPreview("", false)).toBe(false);
    expect(canSubmitCartPreview("   ", false)).toBe(false);
    expect(canSubmitCartPreview("1234", false)).toBe(false);
    expect(canSubmitCartPreview("Laxmi Nagar near metro station", true)).toBe(false);
    expect(canSubmitCartPreview("Laxmi Nagar near metro station", false)).toBe(true);
  });
});

# Twiggy Genie — Browser Demonstration Guide

Use this step-by-step script to demonstrate Twiggy Genie end-to-end in a browser (`http://localhost:3000`).

---

## Prerequisites

Ensure all three services are running in separate terminals:
1. `npm run dev --workspace=@twiggy/api` (`http://localhost:3001`)
2. `npm run dev --workspace=@twiggy/mcp` (`http://localhost:3002/mcp`)
3. `npm run dev --workspace=@twiggy/web` (`http://localhost:3000`)

Open `http://localhost:3000` in your browser.

---

## Step 1: Public Landing Page & Customer Sign Up / Login

1. Inspect the public landing page at `/` (official Twiggy Genie branding, 6-step AI + MCP workflow, 6 supported cities availability checker, and dataset-backed dietary/cuisine categories).
2. Click **Sign Up** (`/signup`) and register with:
   - Full Name, Phone Number, Password (8+ chars), Delivery Address, and a supported City (e.g., `Bengaluru`)
   - Optional: Food Preference (`veg`), Allergies (`peanut`, or check **Skip** to demonstrate `UNKNOWN` safety), and Budget (`500`).
3. You are redirected to `/dashboard` with an `HttpOnly` `twiggy_session` cookie.

## Step 2: Customer Dashboard & Profile / Address Book

1. On `/dashboard`, verify your personalized welcome, total orders, live cart summary, default delivery address, and food safety profile.
2. Open **My Profile** (`/profile`) to edit preferences, toggle the 3-state allergy status (`Skipped / UNKNOWN`, `Confirmed none`, or `Exclude selected`), or add/set a default delivery address.

## Step 3: Search Restaurants & View Menus in AI Chat (`/chat`)

1. Navigate to **Order Food** (`/chat`).
2. Send:
   > `Find open spicy food under ₹300`
   Notice your saved `city`, `diet`, and `allergens` are applied automatically without repeating them.
3. Observe the streamed **Tool Activity Card** showing `search_restaurants` and `get_menu` with input summaries and server-filtered results.

## Step 4: Add Dishes to Cart & Preview Order

1. Send:
   > `Add 1x D0001 to my cart` (or select an eligible dish ID returned in Step 3)
2. Verify the **Live Cart Panel** updates with dish name, quantity, unit price, and grand total.
3. Send:
   > `Preview my order to 12 MG Road, Bengaluru`
4. Observe `preview_order` returning an authoritative preview (`previewId`) and asking for explicit confirmation.

## Step 5: Demonstrate Negative Confirmation Safety

1. While the order preview is pending, send:
   > `I am not confirming this order. Do not place it.`
2. Verify `place_order` is **NOT** called, no unrelated search tools run, and the preview remains unplaced.

## Step 6: Confirm Order Explicitly

1. Send:
   > `Yes, confirm my order.`
2. Observe `place_order` executing **once** with `confirmed: true` and creating the order (`PLACED`).
   *(Orders above `₹2,000` require an explicit second confirmation.)*

## Step 7: Order History, Tracking, Cancellation & Safe Reorder (`/orders`)

1. Navigate to **My Orders** (`/orders`).
2. Select an order to inspect its items, delivery address, and **Status History**.
3. Click **Track Order** or **Advance to CONFIRMED** (simulation), or **Cancel Order** (allowed in `PLACED` / `CONFIRMED`).
4. Click **Reorder to Cart** on a past order:
   - The backend revalidates current availability, live DB prices, current diet, and current allergens.
   - Any unavailable or incompatible dishes are skipped and listed clearly; no order is placed automatically.
   - Click **Review Cart & Confirm in Chat** to complete preview and explicit confirmation.

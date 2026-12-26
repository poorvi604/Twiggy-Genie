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

## Step 1: Load / Configure User Profile

1. Click the **Profile** button in the sidebar to open `ProfileModal`.
2. Set:
   - **City**: `Bengaluru`
   - **Diet**: `veg`
   - **Allergens**: `peanut`
   - **Default Address**: `12 MG Road, Bengaluru`
3. Save the profile. The session uses an HTTP-only cookie (`twiggy_session`) backed by `POST /api/eval/token` and `PATCH /api/me`.

## Step 2: Search Restaurants (Natural Language)

1. In the chat input, send:
   > `Find open vegetarian-friendly restaurants in Bengaluru`
2. Observe the streamed **Tool Activity Card** showing `Search Restaurants` (`search_restaurants`) with input summary and result count.

## Step 3: View Menus

1. Send:
   > `Show me spicy vegetarian dishes under ₹300 from R073`
2. Observe `Get Restaurant Menu` (`get_menu`) executing and displaying only verified vegetarian, peanut-safe dishes with `spiceLevel >= 3` and `price <= 300`.

## Step 4: Add Dishes to Cart

1. Send:
   > `Add 1x D0001 to my cart` (or select a dish ID returned in Step 3)
2. Observe `Add to Cart` (`add_to_cart`) in the chat and verify the **Live Cart Panel** on the right updates automatically with dish name, quantity, unit price, taxes, and grand total.
3. You can also test `+` / `-` / remove controls directly in the Cart Panel.

## Step 5: Preview Order

1. Send:
   > `Preview my order to 12 MG Road, Bengaluru`
2. Observe `Preview Order` (`preview_order`) creating a preview (`previewId`) and showing the authoritative total and confirmation prompt.

## Step 6: Demonstrate Negative Confirmation Safety

1. While the order preview is pending, send:
   > `I am not confirming this order. Do not place it.`
2. Verify:
   - `place_order` is **NOT** called.
   - No unrelated MCP tools (like `search_restaurants`) are called.
   - The assistant acknowledges the refusal and keeps the cart/preview intact.

## Step 7: Confirm Order Explicitly

1. Send:
   > `Yes, confirm my order.`
2. Observe `Place Confirmed Order` (`place_order`) executing **once** with `confirmed: true` and the active `previewId`.
3. Note the returned **Order ID** and status `PLACED` in the Orders section of the right panel.
   *(Optional high-value demo: if cart total exceeds `₹2,000`, the system requires an explicit second confirmation before `place_order` succeeds.)*

## Step 8: Track Order & Simulate Progression

1. Send:
   > `Track my order`
2. Observe `Track Order` (`track_order`) displaying the current status (`PLACED`).
3. Click **Simulate Next Status** in the Orders panel (or call `POST /api/orders/:id/simulate`) to advance `PLACED → CONFIRMED`.

## Step 9: Cancel Order

1. While the order is `PLACED` or `CONFIRMED`, send:
   > `Cancel my order`
2. Observe `Cancel Order` (`cancel_order`) transitioning the order to `CANCELLED`.
   *(Note: orders simulated past `CONFIRMED` into `PREPARING` or later cannot be cancelled, enforced by backend rules.)*

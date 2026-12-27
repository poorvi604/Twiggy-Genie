# Twiggy Genie — API & MCP Reference

All endpoints and tools below are verified directly against `apps/api/src/modules/*` and `apps/mcp/src/mcp/tools/register-tools.ts`.

---

## Part 1: Twiggy Commerce REST API (`http://localhost:3001`)

### Health & Authentication

| Method & Path | Auth | Purpose | Request / Query Inputs | Response & Validation Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/health` | None | Check API & Neon PostgreSQL health | — | Returns `{ ok, status, db }` (`503` if DB unreachable). |
| `POST /api/eval/token` | None | Create a fresh isolated evaluation user & JWT | Body: `{ profile: { diet, allergens?, city?, budget?, name?, address?, lat?, lng? } }` | Returns `{ token }` (`201`). Validates `diet` (`veg \| jain \| egg \| nonveg \| eggetarian`). |
| `POST /api/auth/register` | None | Register customer account + default address | Body: `{ name, phone, password, address, city, email?, diet?, allergens?, allergiesSkipped?, budget? }` | Returns `{ data: { token, user } }` (`201`). `409` on duplicate phone/email; `400` on unsupported city. |
| `POST /api/auth/login` | None | Authenticate customer via phone or email | Body: `{ identifier, password }` | Verifies `scrypt` hash (`timingSafeEqual`); returns `{ data: { token, user } }` (`200`), `401` on mismatch. |
| `POST /api/auth/demo-token` | None | Create a demo user session & JWT | Optional body profile | Returns `{ token, user }` (`201`). |
| `GET /api/me` | Bearer JWT | Get authenticated user profile | — | Returns `{ data: UserProfile }` including `allergiesUnknown`. `401` if token missing/invalid. |
| `PATCH /api/me` | Bearer JWT | Update authenticated user profile | Body: partial `{ name, phone, email, city, diet, allergens, allergiesSkipped, budget, address, lat, lng }` | Updates profile & `allergiesUnknown`; `409` on duplicate phone/email. |
| `GET /api/me/addresses` | Bearer JWT | List saved delivery addresses | — | Returns user-scoped addresses ordered by `isDefault desc`. |
| `POST /api/me/addresses` | Bearer JWT | Add delivery address | Body: `{ label?, addressLine, city, lat?, lng?, isDefault? }` | First address or `isDefault: true` syncs `User.address` & `User.city`. |
| `PATCH /api/me/addresses/:id` | Bearer JWT | Edit saved address | Path: `id`; Body: partial `{ label, addressLine, city, isDefault }` | Enforces ownership (`404` if not owned). |
| `POST /api/me/addresses/:id/default` | Bearer JWT | Set default delivery address | Path: `id` | Enforces ownership (`404`) and syncs `User.address` & `User.city`. |
| `DELETE /api/me/addresses/:id` | Bearer JWT | Delete saved address | Path: `id` | Enforces ownership (`404`); promotes next address if default deleted. |

### Restaurants & Dishes

| Method & Path | Auth | Purpose | Query / Path Inputs | Response & Validation Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/restaurants` | Optional JWT | Search restaurants | Query: `q`, `city`, `cuisine`, `budget`/`maxPriceBand` (`1–4`), `minRating`/`rating` (`0–5`), `available`/`isOpen`, `limit` (`1–50`), `offset` | Returns `{ total, limit, offset, items }`. `rating_desc` default sort. |
| `GET /api/restaurants/:id` | Optional JWT | Get single restaurant | Path: `id` (`R001`–`R120`) | Returns restaurant metadata (`404` if not found). |
| `GET /api/restaurants/:id/menu` | Optional JWT | Get restaurant menu with safety filters | Path: `id`; Query: `q`, `vegType`, `diet`, `jainOnly`, `excludeAllergens`, `minSpice`, `maxSpice`, `minPrice`, `maxPrice`, `maxPrepMinutes`, `deliveryLat`, `deliveryLng`, `sortBy` | Applies user's profile `diet` and `allergens` conservatively unless stricter query filters are given. |
| `GET /api/dishes` | Optional JWT | Search dishes across restaurants | Query: `restaurantId`, `q`, `vegType`, `diet`, `jainOnly`, `excludeAllergens`, `minSpice`, `maxSpice`, `minPrice`, `maxPrice`, `maxPrepMinutes`, `available`/`isOpen`, `limit`, `offset` | Returns matching dishes filtered by diet and conservative allergen safety. |
| `GET /api/dishes/:id` | Optional JWT | Get single dish | Path: `id` (`D0001`–`D3000`) | Returns dish details (`404` if not found). |

### Cart Management (All Require `Authorization: Bearer <token>`)

| Method & Path | Purpose | Inputs | Response & Validation Behavior |
| :--- | :--- | :--- | :--- |
| `GET /api/cart` | Retrieve or initialize user's cart | — | Returns cart items, restaurant, server-calculated pricing (`subtotal`, `taxes`, `deliveryFee`, `total`), and allergen warnings. |
| `POST /api/cart` | Create/ensure user's cart | — | Returns user's cart (`200`/`201`). |
| `DELETE /api/cart` | Clear all items from cart | — | Clears cart items, increments `cart.version` (invalidating stale previews). |
| `POST /api/cart/items` | Add dish to cart | Body: `{ dishId, quantity }` (`1–50`) | Rejects closed restaurants, cross-restaurant mixing, dietary conflicts, and unsafe allergens; ignores any client price. |
| `PATCH /api/cart/items/:dishId` | Update dish quantity | Path: `dishId`; Body: `{ quantity }` (`0–50`) | `0` removes item; increments `cart.version`. |
| `DELETE /api/cart/items/:dishId` | Remove dish from cart | Path: `dishId` | Removes item and increments `cart.version`. |

### Orders & Lifecycle (All Require `Authorization: Bearer <token>`)

| Method & Path | Purpose | Inputs | Response & Validation Behavior |
| :--- | :--- | :--- | :--- |
| `POST /api/orders/preview` | Preview order before placing | Body: `{ deliveryAddress, deliveryLat?, deliveryLng?, maxEtaMinutes?, maxTotal? }` | Rejects empty cart, closed restaurant, `maxEtaMinutes` without coordinates, or `maxTotal` exceeded. Flags `requiresHighValueConfirm` if `total > ₹2,000`. |
| `POST /api/orders` | Place confirmed order | Body: `{ previewId, confirmed, highValueConfirmed? }` | Rejects `confirmed !== true`, stale `cartVersion`, expired/used preview, closed restaurant, or `total > ₹2,000` without `highValueConfirmed: true`. |
| `GET /api/orders` | List user's orders | — | Returns orders owned by `req.user.id` only. |
| `GET /api/orders/:id` | Track a specific order | Path: `id` | Enforces user ownership (`404` if missing/other user). |
| `POST /api/orders/:id/cancel` | Cancel eligible order | Path: `id`; Body: `{ reason? }` | Allowed only when status is `PLACED` or `CONFIRMED`. |
| `POST /api/orders/:id/simulate` | Advance order status | Path: `id` | Progresses `PLACED → CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. |
| `POST /api/orders/:id/reorder` | Safely rebuild cart from past order | Path: `id` | Verifies ownership, restaurant availability, live DB prices, current diet & allergens; skips ineligible items; **never** auto-places order (`orderPlaced: false`). |

---

## Part 2: Twiggy MCP Server (`POST/GET/DELETE http://localhost:3002/mcp`)

All 8 tools require `Authorization: Bearer <token>` (HS256 JWT verified via `@twiggy/api/token`). Restaurant descriptions are sanitized and tagged with `UNTRUSTED_DATA_NOTICE`.

| # | Tool Name | Purpose | Input Parameters (Zod Schema) | Behavior & Error Handling |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `search_restaurants` | Search restaurants | `query?`, `city?`, `cuisine?`, `budget?` (`1–4`), `minRating?` (`0–5`), `available?`, `limit?` (`1–50`, default `20`), `offset?` (`>= 0`) | Calls `GET /api/restaurants`; sanitizes restaurant descriptions. |
| 2 | `get_menu` | Retrieve filtered restaurant menu | `restaurantId` (`R001`), `query?`, `diet?`, `jainOnly?`, `excludeAllergens?`, `minSpice?`, `maxSpice?`, `minPrice?`, `maxPrice?`, `maxPrepMinutes?`, `deliveryLat?`, `deliveryLng?`, `sortBy?` | Calls `GET /api/restaurants/:id/menu`; enforces user's diet & allergen rules. |
| 3 | `add_to_cart` | Add dish to cart | `dishId` (`D0001`), `quantity` (`1–50`, default `1`) | Calls `POST /api/cart/items`; enforces availability, diet, allergens, single-restaurant rule. |
| 4 | `view_cart` | View current cart & totals | `{}` (no inputs) | Calls `GET /api/cart`; returns server-calculated subtotal, taxes, total, and warnings. |
| 5 | `preview_order` | Create order preview | `deliveryAddress` (`5–300` chars), `deliveryLat?`, `deliveryLng?`, `maxEtaMinutes?` (`1–240`), `maxTotal?` | Calls `POST /api/orders/preview`; returns `previewId` and `requiresHighValueConfirm` (`> ₹2,000`). |
| 6 | `place_order` | Place confirmed order | `previewId`, `confirmed` (boolean), `highValueConfirmed?` (boolean, default `false`) | Immediately returns `CONFIRMATION_REQUIRED` (`isError: true`) if `confirmed !== true`; otherwise calls `POST /api/orders`. |
| 7 | `track_order` | Track order status & history | `orderId` | Calls `GET /api/orders/:id`; enforces user ownership. |
| 8 | `cancel_order` | Cancel eligible order | `orderId`, `reason?` | Calls `POST /api/orders/:id/cancel`; rejects orders past `CONFIRMED`. |

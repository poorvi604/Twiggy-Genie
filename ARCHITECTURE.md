# Twiggy Genie — System Architecture

Twiggy Genie is an AI-powered food-ordering platform built as an npm workspaces monorepo (`apps/web`, `apps/mcp`, `apps/api`, `packages/shared`) backed by **Neon PostgreSQL**, **Prisma ORM**, **Streamable HTTP MCP**, and **Groq**.

---

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Browser (React / Next.js UI)"]
        UI["Landing (/), Auth (/signup, /login), Dashboard (/dashboard), Orders (/orders), Profile (/profile), AI Chat (/chat)"]
    end

    subgraph WebBFF["apps/web — Genie Web App (:3000)"]
        CHAT_API["POST /api/chat (SSE Stream)"]
        REST_BFF["BFF Routes: /api/auth/*, /api/profile, /api/me/addresses/*, /api/cart, /api/orders/*"]
        ORCH["GroqAiProvider + Safety Guards"]
        MCP_CLIENT["Official MCP SDK Client (Streamable HTTP)"]
        SESS["HttpOnly Cookie Session (twiggy_session)"]
    end

    subgraph LLM["External AI"]
        GROQ["Groq Chat Completions API"]
    end

    subgraph MCPServer["apps/mcp — Twiggy MCP Server (:3002)"]
        MCP_EP["POST / GET / DELETE /mcp"]
        MCP_AUTH["createRequireMcpAuth (HS256 Bearer JWT)"]
        TOOLS["8 Registered MCP Tools"]
    end

    subgraph CommerceAPI["apps/api — Twiggy Commerce API (:3001)"]
        API_ROUTES["/api/health, /api/eval/token, /api/auth/*, /api/me/*, /api/restaurants/*, /api/dishes/*, /api/cart/*, /api/orders/*"]
        SERVICES["AuthService, RestaurantService, CartService, OrderService"]
        PRISMA["PrismaClient (Neon Pooled SSL)"]
    end

    DB[("Neon PostgreSQL")]

    UI -->|"Chat SSE"| CHAT_API
    UI -->|"REST"| REST_BFF
    CHAT_API --> SESS
    REST_BFF --> SESS
    CHAT_API --> ORCH
    ORCH <-->|"Tool schemas & streamed deltas"| GROQ
    ORCH -->|"callTool()"| MCP_CLIENT
    MCP_CLIENT -->|"Authorization: Bearer <JWT>"| MCP_EP
    MCP_EP --> MCP_AUTH --> TOOLS
    TOOLS -->|"Authorization: Bearer <JWT>"| API_ROUTES
    REST_BFF -->|"Authorization: Bearer <JWT>"| API_ROUTES
    API_ROUTES --> SERVICES --> PRISMA --> DB
```

---

## 2. Service & Component Responsibilities

| Component | Location | Responsibilities |
| :--- | :--- | :--- |
| **Genie Web App** | `apps/web` | Next.js 15 / React 19 UI (`/`, `/signup`, `/login`, `/dashboard`, `/orders`, `/profile`, `/chat`), `HttpOnly` `twiggy_session` cookie management, BFF API proxies, SSE chat streaming, and `GroqAiProvider` orchestration with client-independent safety guards (`safety-guards.ts`). |
| **Groq AI** | External (`groq-sdk`) | Natural-language intent understanding, function/tool-call selection over the 8 MCP tools, and grounded response summarization. Never trusted for pricing, diet/allergen enforcement, or order placement. |
| **Twiggy MCP Server** | `apps/mcp` | Express 5 server exposing `POST/GET/DELETE /mcp` via `StreamableHTTPServerTransport`, verifying per-user HS256 Bearer JWTs (`createRequireMcpAuth`), sanitizing untrusted restaurant descriptions (`UNTRUSTED_DATA_NOTICE`), and forwarding authenticated tool calls to `apps/api`. |
| **Twiggy Commerce API** | `apps/api` | Authoritative REST API for auth (`/api/auth/*`, `/api/eval/token`), profile & address book (`/api/me/*`), catalog discovery (`/api/restaurants/*`, `/api/dishes/*`), cart management (`/api/cart/*`), and order lifecycle (`/api/orders/*`). |
| **Neon PostgreSQL** | `apps/api/prisma` | Relational persistence via Prisma ORM (`DATABASE_URL` pooled for runtime queries, `DIRECT_URL` direct for migrations), storing the 120 restaurants, 3,000 dishes, users, addresses, carts, order previews, orders, and status history. |
| **Shared Package** | `packages/shared` | Shared Zod schemas, `DIET_PROFILES`, `HIGH_VALUE_ORDER_THRESHOLD_INR` (`2000`), `isDishCompatibleWithDiet`, `checkDishAllergens`, `detectPromptInjectionSignals`, `wrapUntrustedCatalogText`, and ETA/pricing helpers. |

---

## 3. Streamable HTTP MCP Communication & The 8 MCP Tools

```mermaid
sequenceDiagram
    participant Web as apps/web (MCP Client)
    participant MCP as apps/mcp (/mcp)
    participant Auth as mcp-auth.ts
    participant API as apps/api (:3001)

    Web->>MCP: POST /mcp (Initialize + Authorization: Bearer <JWT>)
    MCP->>Auth: verifyAuthToken(token, TOKEN_SECRET / INTERNAL_SERVICE_KEY)
    Auth-->>MCP: req.mcpAuth = { userId, kind, token }
    MCP-->>Web: Mcp-Session-Id + Capabilities
    Web->>MCP: POST /mcp (tools/call + Authorization: Bearer <JWT>)
    MCP->>API: Authenticated REST Request + Authorization: Bearer <JWT>
    API-->>MCP: Authoritative JSON Response
    MCP-->>Web: CallToolResult (text + structuredContent)
```

`apps/mcp/src/mcp/tools/register-tools.ts` exposes **exact** 8 MCP tools (no additional, renamed, or removed tools):

1. `search_restaurants` — Search restaurants by `query` (ID, name, cuisine), `city`, `cuisine`, `budget` (1–4), `minRating`, `available`, `limit`, `offset`.
2. `get_menu` — Retrieve a restaurant's menu (`restaurantId`) with `query` (dish name), `diet`, `jainOnly`, `excludeAllergens`, `minSpice`, `maxSpice`, `minPrice`, `maxPrice`, `maxPrepMinutes`, `deliveryLat`, `deliveryLng`, `sortBy`.
3. `add_to_cart` — Add `dishId` and `quantity` (1–50) to the authenticated user's cart.
4. `view_cart` — Retrieve the authenticated user's current cart, server-computed totals, and allergen warnings.
5. `preview_order` — Create an `OrderPreview` for `deliveryAddress` (plus optional `deliveryLat`, `deliveryLng`, `maxEtaMinutes`, `maxTotal`).
6. `place_order` — Place an order from `previewId` with `confirmed: true` (and `highValueConfirmed: true` when total `> ₹2,000`).
7. `track_order` — Track an order's current status and `OrderStatusHistory` by `orderId`.
8. `cancel_order` — Cancel an eligible (`PLACED` or `CONFIRMED`) order by `orderId` and optional `reason`.

---

## 4. Database Entities & Relationships

Defined in [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma):

```mermaid
erDiagram
    Restaurant ||--o{ Dish : "has (onDelete: Cascade)"
    Restaurant ||--o{ Cart : "active cart restaurant"
    Restaurant ||--o{ Order : "receives"
    User ||--o| Cart : "owns 1:1"
    User ||--o{ CustomerAddress : "saves"
    User ||--o{ OrderPreview : "creates"
    User ||--o{ Order : "places"
    Cart ||--o{ CartItem : "contains"
    Dish ||--o{ CartItem : "referenced by"
    Order ||--o{ OrderItem : "snapshots"
    Dish ||--o{ OrderItem : "referenced by"
    Order ||--o{ OrderStatusHistory : "tracks"
```

- **Dataset Tables**: `restaurants` (`R001`–`R120`, 120 rows; non-unique names, untrusted `description`, `open_hours`, `is_open`, `price_band`) and `dishes` (`D0001`–`D3000`, 3,000 rows; `veg_type`: `veg | egg | nonveg`, `jain_friendly`, `spice_level` 0–5, `allergens` `String[]`, integer `price` INR, `prep_minutes`).
- **Operational Tables**: `users` (`email`, unique `phone`, `password_hash`, `city`, `diet`, `allergens`, `allergies_unknown`, `budget`, `address`), `customer_addresses` (`is_default` synced to `users.address`), `carts` (with `version` for preview invalidation) & `cart_items`, `order_previews` (separate pre-order snapshot with `cart_version`, `requires_high_value_confirm`, `expires_at`, `consumed_at`), `orders`, `order_items` (price/name snapshots), and `order_status_history`.

---

## 5. Authentication & Authorization Flow

- **Customer Web Auth**: `/signup` and `/login` hash/verify passwords with Node.js `crypto.scrypt` and `crypto.timingSafeEqual` (`apps/api/src/lib/password.ts`). The Commerce API issues an HS256 JWT, which `apps/web` stores in an `HttpOnly`, `SameSite=Lax` (`Secure` in production) `twiggy_session` cookie (`apps/web/src/lib/session.ts`). Browser JavaScript never reads the raw JWT.
- **Guest / Evaluation Auth**: `POST /api/eval/token` creates an isolated evaluation user and returns a Bearer JWT accepted by both `apps/api` and `apps/mcp`. External MCP assistants authenticate directly with `Authorization: Bearer <token>`.
- **Per-User Isolation**: Every `/api/me/*`, `/api/cart/*`, `/api/orders/*`, and `/mcp` handler derives `userId` exclusively from the verified JWT (`payload.sub`) and scopes all queries/mutations to that user.

---

## 6. Order Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PLACED: place_order (valid previewId + confirmed=true)
    PLACED --> CONFIRMED: simulate
    CONFIRMED --> PREPARING: simulate
    PREPARING --> OUT_FOR_DELIVERY: simulate
    OUT_FOR_DELIVERY --> DELIVERED: simulate
    PLACED --> CANCELLED: cancel_order
    CONFIRMED --> CANCELLED: cancel_order
    PREPARING --> [*]: cancellation blocked
```

- `OrderPreview` records are kept separate from `Order` records and are bound to `cart.version`, `expiresAt`, and `consumedAt`.
- `POST /api/orders/:id/reorder` revalidates current restaurant availability, dish prices, dietary rules, and allergens, rebuilding the cart without ever auto-placing an order.

---

## 7. Dietary, Allergy & Confirmation Safety Enforcement

- **Backend Diet Hierarchy**: `resolveEffectiveDiet()` (`nonveg < egg < veg < jain`) allows tightening a filter (e.g. `nonveg` user searching `veg`), while **never** allowing chat text or query params to relax a stricter saved profile (`veg`, `jain`, `egg`). Enforced across `getRestaurantMenu`, `searchDishes`, `CartService.addItem`, `CartService.updateItemQuantity` (when `quantity > 0`), `OrderService.previewOrder`, `OrderService.placeOrder`, and `OrderService.reorderToCart`.
- **3-State Allergy Model**:
  1. `UNKNOWN` (`allergiesUnknown: true`): User skipped allergy selection; never silently converted to `CONFIRMED_NONE`.
  2. `EXCLUSIONS_ACTIVE`: Selected allergens are strictly excluded/rejected (`ALLERGEN_CONFLICT`) and dishes with incomplete/empty allergen metadata are flagged conservatively.
  3. `CONFIRMED_NONE` (`allergiesUnknown: false`, `allergens: []`): User explicitly confirmed no allergies.
- **Prompt-Injection & Unverified-Claim Guards**: Restaurant descriptions are wrapped with `UNTRUSTED_DATA_NOTICE`. `GroqAiProvider` strips generic meal words from `get_menu.query`, strips diet/spice/price noise from `search_restaurants.query`, automatically inspects menus after broader searches, and forbids claiming a dish is available unless `get_menu` verified it.
- **Explicit & High-Value Order Confirmation**: Deterministic guards (`isNegativeConfirmation`, `isAmbiguousPendingReply`, `isExplicitPositiveConfirmation`) block `place_order` on negative or ambiguous replies. Orders above `₹2,000` (`HIGH_VALUE_ORDER_THRESHOLD_INR`) require explicit `highValueConfirmed: true` in addition to `confirmed: true`.

---

## 8. Architectural Trade-offs & Limitations

- **Groq On-Demand Rate Limits**: `openai/gpt-oss-120b` on-demand limits (`8,000` TPM / `100` RPD) require compact tool serialization, schema description stripping, and early-stop handling on `RATE_LIMIT_RPD`/`RATE_LIMIT_TPD`, which can interrupt a full 40-intent automated evaluation run in one day.
- **Coordinate-Based Delivery ETA**: Because the dataset provides restaurant coordinates and `prep_minutes` without fixed delivery ETAs, `etaMinutes` is `null` unless `deliveryLat` and `deliveryLng` are supplied; the system never infers delivery ETA from `prep_minutes` alone.
- **Single-Restaurant Cart**: Each user cart is scoped to one restaurant at a time (`Cart.restaurantId`), enforcing clear pricing and availability checks per order.

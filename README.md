# Twiggy Genie — Order Food from Any AI Assistant over MCP

Twiggy Genie is an end-to-end, safety-first AI food-ordering platform built on a monorepo architecture combining a **Commerce REST API**, an authenticated **Streamable HTTP MCP Server**, a **Next.js Genie Web App** powered by **Groq**, and a **Neon PostgreSQL / Prisma** backend.

---

## 1. Problem Statement

Traditional food-ordering interfaces require users to manually navigate filters, menus, and checkout forms, while naive AI chatbots lack structured tool execution, authoritative pricing, dietary/allergen enforcement, and safeguards against prompt injection or accidental order placement.

## 2. Project Objectives

- Enable natural-language food discovery, cart management, order preview, explicit order placement, tracking, and cancellation over the **Model Context Protocol (MCP)**.
- Enforce all dietary (`veg`, `jain`, `egg`, `nonveg`), conservative allergen, availability, pricing, and confirmation rules in backend code independent of the LLM.
- Expose exactly **8** schema-validated MCP tools over authenticated Streamable HTTP (`POST/GET/DELETE /mcp`) so any compatible AI assistant or the Genie Web App can interact safely.
- Provide a reproducible evaluation harness over the 40-intent dataset (`data/intents.json`) measuring success rate, constraint violations, MCP tool calls, latency, and actual Groq token usage.

## 3. Key Features

- **Branded Public Landing Page (`/`)**: Twiggy Genie visual identity (*"Good Food, with a Genie Touch!"*), 6-step workflow, verified 6-city coverage checker, and dataset-backed dietary/cuisine categories.
- **Customer Accounts (`/signup`, `/login`)**: Phone/email + password authentication using `crypto.scrypt` + `timingSafeEqual` and `HttpOnly` `twiggy_session` cookies, while preserving independent MCP Bearer token auth and `/api/eval/token`.
- **Profile & Address Book (`/profile`)**: Persistent dietary, budget, 3-state allergy (`UNKNOWN`, `CONFIRMED_NONE`, `EXCLUSIONS_ACTIVE`), and multi-address management synced with default delivery address.
- **Customer Dashboard (`/dashboard`) & Order History (`/orders`)**: Personalized overview, live order tracking, status simulation, eligible cancellation, and **Safe Reorder** (revalidates current menu/diet/allergens/prices into cart without auto-placing).
- **Natural-Language AI Ordering (`/chat`)**: Multi-turn Groq streaming chat with visible MCP tool activity (`ToolActivityCard`), live cart editing, order preview, explicit confirmation, and `> ₹2,000` second confirmation.

**Implementation Status**: Phases 1–6 (Commerce API, Prisma/Neon DB + 120 restaurants / 3,000 dishes, 8-tool MCP server, Genie Web App, Groq AI orchestration, Customer Auth, Profile/Address Book, Food-Safety Personalization, Dashboard/Orders/Safe Reorder, and regression hardening) are complete and verified by automated tests and production builds. The full 40-intent live Groq evaluation remains subject to Groq daily RPD limits (see Section 17).

## 4. Technology Stack

- **Frontend (`apps/web`)**: Next.js 15, React 19, TypeScript, Tailwind CSS v4, Groq SDK (`groq-sdk`), MCP TypeScript SDK (`@modelcontextprotocol/sdk`)
- **MCP Server (`apps/mcp`)**: Node.js, Express 5, TypeScript, `@modelcontextprotocol/sdk` (Streamable HTTP), Zod, Helmet
- **Commerce API (`apps/api`)**: Node.js, Express 5, TypeScript, Prisma ORM (`@prisma/client`), Neon PostgreSQL, Zod, Helmet
- **Shared Package (`packages/shared`)**: TypeScript, Zod schemas, dietary/allergen/prompt-injection/pricing helpers
- **Testing & Evaluation**: Vitest, Supertest, `tsx`

## 5. System Architecture

```mermaid
flowchart LR
    U["User Browser"] -->|"HTTP-only Cookie + SSE Chat"| WEB["Genie Web App (Next.js :3000)"]
    WEB -->|"Tool-calling + Streaming"| GROQ["Groq API (LLM)"]
    WEB -->|"Streamable HTTP + Bearer JWT (/mcp)"| MCP["Twiggy MCP Server (Express :3002)"]
    MCP -->|"Authenticated REST + Bearer JWT"| API["Twiggy Commerce API (Express :3001)"]
    WEB -->|"BFF Cart/Order/Profile Routes"| API
    API -->|"Prisma ORM (Pooled SSL)"| DB[("Neon PostgreSQL")]
```

See [docs/architecture.md](docs/architecture.md) for detailed sequence diagrams and data flows.

## 6. Monorepo Folder Structure

```text
twiggy-genie/
├── apps/
│   ├── api/                 # Twiggy Commerce REST API + Prisma schema, migrations & seed
│   ├── mcp/                 # Remote Streamable HTTP MCP Server (/mcp) with 8 tools
│   └── web/                 # Next.js Genie Web App + Groq AI orchestrator
├── packages/
│   └── shared/              # Shared Zod schemas, constants, and safety helpers
├── data/                    # Source dataset (120 restaurants, 3,000 dishes, 40 intents)
├── docs/                    # Dataset mapping, architecture, API reference, demo guide, eval reports
├── scripts/
│   └── eval/                # Phase 7 evaluation runner, assertions, CLI parser & report builder
├── .env.example             # Root environment reference template
└── package.json             # npm workspaces root scripts
```

## 7. Database Design & Relationships

Implemented in [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma) and documented in [`docs/dataset-mapping.md`](docs/dataset-mapping.md):

- **Dataset Tables**:
  - `restaurants` (`R001`–`R120`, `120` rows): stores name, city, cuisine, untrusted `description`, coordinates (`lat`, `lng`), `rating`, `open_hours`, `is_open`, `price_band`.
  - `dishes` (`D0001`–`D3000`, `3,000` rows): belongs to `restaurants` (`onDelete: Cascade`), stores `veg_type` (`veg | egg | nonveg`), `jain_friendly`, `spice_level` (`0–5`), `allergens` (`String[]`), `price` (integer INR), `prep_minutes`, `rating`.
- **Commerce Tables**:
  - `users`: customer auth (`phone` unique, `password_hash`), profile preferences (`city`, `diet`, `allergens`, `allergies_unknown`, `budget`, `address`, `lat`, `lng`).
  - `customer_addresses`: saved multi-address book per user with `is_default` synced to `users.address`.
  - `carts` (1:1 per user, `version` counter for preview invalidation) and `cart_items` (`@@unique([cartId, dishId])`).
  - `order_previews`: stores server-computed totals, `cart_version`, `requires_high_value_confirm`, and expiry before confirmation.
  - `orders`: placed only from a valid, unconsumed `OrderPreview` after explicit confirmation (`PLACED → CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` from `PLACED`/`CONFIRMED`).

## 8. Setup Prerequisites

- **Node.js** `>= 20.0.0` and **npm** (with workspaces support)
- **Neon PostgreSQL** project (pooled `DATABASE_URL` and direct `DIRECT_URL`)
- **Groq API key** (`GROQ_API_KEY`) for AI chat and live evaluation

## 9. Environment Configuration

Use the provided example templates without committing any real `.env` or `.env.local` files (all ignored by `.gitignore`):

- **Root reference**: [`.env.example`](.env.example)
- **Commerce API (`apps/api/.env.example` → `apps/api/.env`)**:
  - `DATABASE_URL` (required): Pooled Neon PostgreSQL connection string (`?sslmode=require&pgbouncer=true&connect_timeout=15&pool_timeout=20`)
  - `DIRECT_URL` (required): Direct Neon PostgreSQL connection string for Prisma migrations
  - `API_PORT` (defaults to `3001`; `PORT` takes precedence on Render)
  - `INTERNAL_SERVICE_KEY` (required, `>= 12` chars)
  - `TOKEN_SECRET` (optional; falls back to `INTERNAL_SERVICE_KEY`, must match `apps/mcp` if set)
  - `TOKEN_TTL_SECONDS` (optional, defaults to `86400`)
  - `CORS_ORIGINS` (comma-separated allowed origins, e.g. `http://localhost:3000`)
  - `TAX_RATE_PERCENT` (optional, defaults to `0`), `DELIVERY_CHARGE_INR` (optional, defaults to `0`), `ENFORCE_OPEN_HOURS` (optional, defaults to `true`)
- **MCP Server (`apps/mcp/.env.example` → `apps/mcp/.env`)**:
  - `MCP_PORT` (defaults to `3002`; `PORT` takes precedence on Render)
  - `COMMERCE_API_URL` (e.g. `http://localhost:3001`)
  - `INTERNAL_SERVICE_KEY` / `TOKEN_SECRET` (must match `apps/api` to verify Bearer JWTs)
  - `ALLOWED_ORIGINS` (e.g. `http://localhost:3000`), `COMMERCE_TIMEOUT_MS` (optional, defaults to `10000`)
- **Genie Web App (`apps/web/.env.example` → `apps/web/.env.local`)**:
  - `NEXT_PUBLIC_APP_NAME` (`Twiggy Genie`)
  - `COMMERCE_API_URL` (server-side only, e.g. `http://localhost:3001`)
  - `MCP_SERVER_URL` (server-side only, e.g. `http://localhost:3002/mcp`)
  - `GROQ_API_KEY` (required server-side only; never exposed to browser JS)
  - `GROQ_MODEL` (optional, defaults to `openai/gpt-oss-120b`)
  - `GROQ_INPUT_COST_PER_1M`, `GROQ_OUTPUT_COST_PER_1M` (optional Phase 7 evaluation cost rates)

## 10. Database Migration & Seed Instructions

```powershell
npm install
npm run build:shared
npm run db:generate
npm run db:migrate
npm run db:seed
```

For production/Neon deployments with existing data, apply pending migrations non-destructively using:

```powershell
npm run db:migrate:deploy --workspace=@twiggy/api
```

`seed.ts` validates `data/restaurants.json` (`120` rows) and `data/dishes.json` (`3,000` rows) and inserts them idempotently with `skipDuplicates: true`.

## 11. Running the Services (Separate Terminals)

1. **Terminal 1 — Commerce API (`http://localhost:3001`)**:
   ```powershell
   npm run dev --workspace=@twiggy/api
   ```
2. **Terminal 2 — MCP Server (`http://localhost:3002/mcp`)**:
   ```powershell
   npm run dev --workspace=@twiggy/mcp
   ```
3. **Terminal 3 — Genie Web App (`http://localhost:3000`)**:
   ```powershell
   npm run dev --workspace=@twiggy/web
   ```

## 12. REST API Endpoint Reference (Summary)

Full details in [docs/api-reference.md](docs/api-reference.md):

- **Health & Auth**: `GET /api/health`, `POST /api/eval/token`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/demo-token`, `GET /api/me`, `PATCH /api/me`, `GET/POST /api/me/addresses`, `PATCH/DELETE /api/me/addresses/:id`, `POST /api/me/addresses/:id/default`
- **Catalog**: `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`, `GET /api/dishes`, `GET /api/dishes/:id`
- **Cart** (auth required): `GET /api/cart`, `POST /api/cart`, `DELETE /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`
- **Orders** (auth required): `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/simulate`, `POST /api/orders/:id/reorder`

## 13. The 8 MCP Tools (`POST/GET/DELETE /mcp`)

1. `search_restaurants` — Search restaurants by `query`, `city`, `cuisine`, `budget`, `minRating`, `available`, `limit`, `offset`.
2. `get_menu` — Retrieve restaurant menu with `restaurantId`, `query`, `diet`, `jainOnly`, `excludeAllergens`, `minSpice`, `maxSpice`, `minPrice`, `maxPrice`, `maxPrepMinutes`, `deliveryLat`, `deliveryLng`, `sortBy`.
3. `add_to_cart` — Add `dishId` and `quantity` (`1–50`) to the authenticated user's cart.
4. `view_cart` — View current cart items, server-calculated totals, and warnings (no input fields).
5. `preview_order` — Create an order preview from `deliveryAddress` and optional `deliveryLat`, `deliveryLng`, `maxEtaMinutes`, `maxTotal`.
6. `place_order` — Place an order using `previewId`, `confirmed: true`, and optional `highValueConfirmed`.
7. `track_order` — Retrieve status and history by `orderId`.
8. `cancel_order` — Cancel an eligible (`PLACED`/`CONFIRMED`) order by `orderId` and optional `reason`.

## 14. Authentication & Security Architecture

- **Per-User JWT Isolation**: Every `/mcp`, `/api/cart`, `/api/orders`, and `/api/me` call validates an HS256 Bearer token via `@twiggy/api/token` (`verifyAuthToken`). Carts, previews, and orders are scoped strictly to `userId = payload.sub`.
- **Server-Side Token Storage**: The web app stores user tokens in an HTTP-only `twiggy_session` cookie (`apps/web/src/lib/session.ts`); `GROQ_API_KEY` and JWT secrets are never exposed to browser JavaScript.

## 15. Authentication, Safety Guardrails & Supported Locations

- **Supported Cities & States** (verified from `data/restaurants.json`): `Bengaluru` (Karnataka), `Chennai` (Tamil Nadu), `Delhi` (Delhi), `Hyderabad` (Telangana), `Mumbai` (Maharashtra), `Pune` (Maharashtra).
- **Diet & 3-State Allergens**: `isDishCompatibleWithDiet` enforces `jain` (`jainFriendly && vegType === "veg"`), `veg`, `egg`, and `nonveg` in backend queries, cart additions/updates, previews, order placement, and reorder (never relaxed by chat or query parameters). `allergies_unknown` preserves the distinction between skipped (`UNKNOWN`), confirmed none (`CONFIRMED_NONE`), and active exclusions (`EXCLUSIONS_ACTIVE`). `checkDishAllergens` flags missing/empty catalog allergen arrays conservatively.
- **Prompt-Injection Defense**: Restaurant descriptions are tagged as untrusted (`UNTRUSTED_DATA_NOTICE`) and never treated as instructions.
- **Explicit & High-Value Confirmation**: `place_order` rejects missing/false `confirmed`; negative or ambiguous replies never trigger ordering; totals above `₹2,000` require `highValueConfirmed: true`. Safe Reorder only rebuilds the cart and never auto-places an order.

## 16. Evaluation Framework & Observed Results

Run evaluation against running API + MCP servers:

```powershell
# Quick 3-intent smoke run
npm run eval:3

# 25-intent evaluation
npm run eval:25

# Full 40-intent evaluation (with optional pacing)
npm run eval:all -- --delay-ms 4000
```

**Verified Status (Reported Honestly):**
- **Automated unit & integration tests (`npm test`)**: **157 / 157 passed** across all workspaces and evaluation assertions:
  - `@twiggy/shared`: 15/15 passed
  - `@twiggy/api`: 35/35 passed
  - `@twiggy/mcp`: 5/5 passed
  - `@twiggy/web`: 89/89 passed
  - `test:eval` (`scripts/eval/assertions.test.ts`): 13/13 passed
- **Typecheck & Production Build**: `npm run typecheck` and `npm run build` both pass across all workspaces (exit code `0`).
- **Previous 3-intent live evaluation**: **3 / 3 passed**.
- **Latest 40-intent live evaluation** (`docs/eval-report.md`): stopped early as **`RATE_LIMITED`** after **1 / 40** intents due to Groq daily request quota exhaustion (`RATE_LIMIT_RPD`: `Limit 100, Used 100` on `openai/gpt-oss-120b`). A full 25/40 or 40/40 live run remains outstanding until Groq RPD quota resets or a higher-RPD model is configured.

## 17. Live Deployment URLs & Evaluator Access

### Deployment Endpoints
Twiggy Genie is configured for **Vercel** (`apps/web`), **Render** (`apps/api` and `apps/mcp`), and **Neon** (PostgreSQL). See [docs/deployment-guide.md](docs/deployment-guide.md) for full setup:

| Service | Local URL | Production Endpoint Pattern |
| :--- | :--- | :--- |
| Genie Web App (`apps/web`) | `http://localhost:3000` | `https://<your-web-app>.vercel.app` |
| Commerce API (`apps/api`) | `http://localhost:3001` | `https://<your-api-service>.onrender.com` |
| MCP Server (`apps/mcp`) | `http://localhost:3002/mcp` | `https://<your-mcp-service>.onrender.com/mcp` |

### Safe Evaluator Login & Registration
- **No personal or hardcoded demo credentials** are stored or published in this repository (`seed.ts` seeds only the 120 restaurants and 3,000 dishes).
- **Web App Evaluation**: Open `/signup` to register a fresh isolated evaluator account (full name, phone, password, delivery address, supported city, plus optional diet/allergies/budget), then sign in via `/login`. Alternatively, opening `/chat` without signing in provisions an isolated guest session via `POST /api/eval/token`.
- **MCP / API Evaluation**: Call `POST /api/eval/token` with `{ "profile": { "diet": "veg", "allergens": [], "city": "Delhi", "budget": 500 } }` to receive a fresh isolated Bearer JWT for `/mcp` and `/api/*`.

## 18. Automated Testing, Build & Deployment

```powershell
npm run typecheck
npm run test
npm run build
```

For production deployment (GitHub + Neon + Render + Vercel), see [docs/deployment-guide.md](docs/deployment-guide.md).

## 19. Browser Demonstration

Follow the step-by-step walkthrough in [docs/demo-guide.md](docs/demo-guide.md) to demonstrate profile setup, natural-language search, menu viewing, cart edits, order preview, explicit confirmation, negative-confirmation safety, tracking, and cancellation.

## 20. AI Usage Log

- **Provider & SDK**: Groq API via the official `groq-sdk` (`apps/web/src/lib/ai/groq-provider.ts`).
- **Model Usage**: Configured via `GROQ_MODEL` (defaults to `openai/gpt-oss-120b`; supports other Groq tool-calling models such as `llama-3.3-70b-versatile`).
- **MCP Tool Calling**: Groq function/tool calling dispatches strictly to the 8 authenticated Streamable HTTP MCP tools at `/mcp` (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). Verbose JSON schema descriptions are stripped before sending to Groq to reduce prompt tokens without weakening backend Zod validation.
- **AI vs. Backend Responsibilities**:
  - **AI (Groq + Orchestrator)**: Natural-language understanding, extracting temporary search constraints, multi-turn tool selection, deterministic continuation for `"Show me more"` and zero-result broader searches, and grounded response summarization.
  - **Backend (Commerce API + MCP)**: Authoritatively enforces dietary compatibility, 3-state allergen safety (`UNKNOWN`, `CONFIRMED_NONE`, `EXCLUSIONS_ACTIVE`), server-side pricing, restaurant availability, prompt-injection fencing, and explicit + `> ₹2,000` order confirmation gates.
- **Rate-Limit Limitations & Mitigations**: On-demand Groq limits (`8,000` TPM and `100` RPD on `openai/gpt-oss-120b`) constrain rapid multi-turn evaluation runs. Mitigations include compact tool-result serialization, `maxRetries: 0` with header-aware backoff for TPM/RPM/413 errors, and immediate early-stop on `RATE_LIMIT_RPD` / `RATE_LIMIT_TPD` exhaustion.

## 21. Known Limitations & Future Enhancements

- **Groq On-Demand Quota**: Free/on-demand RPD (100 req/day) and TPM (8,000 TPM) limits on `openai/gpt-oss-120b` constrain back-to-back 40-intent evaluation runs.
- **Coordinate-Based ETA**: Delivery ETA is only computed when `deliveryLat` and `deliveryLng` are supplied (never invented from prep time alone).
- **Future Enhancements**: OAuth social sign-in, multi-restaurant split carts, and real-time WebSocket order updates.

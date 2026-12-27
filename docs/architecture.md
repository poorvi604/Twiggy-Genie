# Twiggy Genie — System Architecture

## 1. Overall System Architecture

Twiggy Genie separates conversational AI orchestration, MCP tool execution, business logic, and data persistence into four workspace packages:

```mermaid
flowchart TB
    subgraph Client["Browser (React / Next.js UI)"]
        UI["Landing (/), Auth (/login, /signup), Dashboard (/dashboard), Orders (/orders), Profile (/profile), AI Chat (/chat)"]
    end

    subgraph WebBFF["apps/web (Next.js Server :3000)"]
        CHAT_API["POST /api/chat (SSE Stream)"]
        REST_BFF["/api/auth/*, /api/profile, /api/me/addresses/*, /api/cart, /api/orders/*"]
        ORCH["Orchestrator + GroqAiProvider + Safety Guards"]
        MCP_CLIENT["Official MCP SDK Client (StreamableHTTP)"]
        SESS["HTTP-Only Session Cookie (twiggy_session)"]
    end

    subgraph LLM["External AI"]
        GROQ["Groq Chat Completions API"]
    end

    subgraph MCPServer["apps/mcp (Express :3002)"]
        MCP_EP["POST / GET / DELETE /mcp"]
        MCP_AUTH["createRequireMcpAuth (HS256 JWT)"]
        TOOLS["8 Registered MCP Tools"]
    end

    subgraph CommerceAPI["apps/api (Express :3001)"]
        API_ROUTES["/api/health, /api/eval, /api/auth, /api/me, /api/restaurants, /api/dishes, /api/cart, /api/orders"]
        SERVICES["RestaurantService, CartService, OrderService, AuthService"]
        PRISMA["PrismaClient (Neon Pooled)"]
    end

    DB[("Neon PostgreSQL")]

    UI -->|"Chat SSE"| CHAT_API
    UI -->|"REST"| REST_BFF
    CHAT_API --> SESS
    REST_BFF --> SESS
    CHAT_API --> ORCH
    ORCH <-->|"Tool schemas & streamed deltas"| GROQ
    ORCH -->|"callTool()"| MCP_CLIENT
    MCP_CLIENT -->|"Authorization: Bearer <token>"| MCP_EP
    MCP_EP --> MCP_AUTH --> TOOLS
    TOOLS -->|"Authorization: Bearer <token>"| API_ROUTES
    REST_BFF -->|"Authorization: Bearer <token>"| API_ROUTES
    API_ROUTES --> SERVICES --> PRISMA --> DB
```

---

## 2. Genie Web App → Groq → MCP Request Flow

1. The browser sends `POST /api/chat` with the conversation messages and `conversationId` (validated by Zod in `apps/web/src/lib/chat-request.ts`).
2. The Next.js server reads the user's JWT from the HTTP-only `twiggy_session` cookie (creating a fresh guest session via `POST /api/eval/token` if needed).
3. `GroqAiProvider.runTurn()` builds a compact system prompt containing the user's authenticated profile (`city`, `diet`, `allergens`, `budget`, `address`), active search constraints, and pending preview state.
4. Before any MCP tool runs, deterministic safety guards in `apps/web/src/lib/ai/safety-guards.ts`:
   - Block `place_order` on negative or ambiguous confirmations.
   - Enforce `memory.activeConstraints` (`diet`, `excludeAllergens`, `maxPrice`, `minSpice`, `maxSpice`) so the LLM cannot silently relax filters.
   - Strip generic meal/diet words (`"light"`, `"lunch"`, `"jain"`, `"veg"`) from `get_menu.query`.
   - Automatically continue checking remaining cached open restaurants when `get_menu` returns `0` matches.
5. Each MCP tool invocation emits `tool_call` and `tool_result` SSE events to the browser so the user sees live tool progress.

---

## 3. MCP Streamable HTTP Communication

```mermaid
sequenceDiagram
    participant Web as apps/web (MCP Client)
    participant MCP as apps/mcp (/mcp)
    participant Auth as mcp-auth.ts
    participant API as apps/api (:3001)

    Web->>MCP: POST /mcp (Initialize + Authorization: Bearer <JWT>)
    MCP->>Auth: verifyAuthToken(token, TOKEN_SECRET)
    Auth-->>MCP: req.mcpAuth = { userId, kind, token }
    MCP-->>Web: Mcp-Session-Id + Capabilities
    Web->>MCP: POST /mcp (tools/call: search_restaurants | get_menu | ...)
    MCP->>API: HTTP Request + Authorization: Bearer <JWT>
    API-->>MCP: Authoritative JSON Response
    MCP-->>Web: CallToolResult (text + structuredContent)
```

- Session transport uses `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk`.
- Every `POST`, `GET`, and `DELETE /mcp` request requires a valid `Authorization: Bearer <token>` header verified with `@twiggy/api/token`.

---

## 4. Commerce API & PostgreSQL Flow

- `apps/api` runs Express 5 with `helmet()`, CORS allowlisting, Zod request validation (`validateBody`, `validateQuery`, `validateParams`), and centralized error handling.
- `PrismaClient` connects to Neon PostgreSQL via `DATABASE_URL` (pooled) for runtime queries and `DIRECT_URL` for Prisma migrations (`apps/api/prisma/schema.prisma`).
- Health checks (`GET /api/health`) and service queries handle transient idle Neon connection drops cleanly.

---

## 5. Order Placement & Confirmation Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant Web as Genie Web / Groq
    participant MCP as MCP Server
    participant API as Commerce API
    participant DB as Neon PostgreSQL

    U->>Web: "Preview my order to 12 MG Road, Bengaluru"
    Web->>MCP: preview_order(deliveryAddress)
    MCP->>API: POST /api/orders/preview
    API->>DB: Read Cart + Dishes, create OrderPreview (cartVersion)
    API-->>Web: previewId, subtotal, taxes, total, requiresHighValueConfirm
    Web-->>U: Show Order Preview & ask for explicit confirmation

    alt User says "No" / "Not yet" / "Maybe"
        U->>Web: Negative or ambiguous reply
        Web-->>U: Acknowledge refusal; keep OrderPreview unplaced
    else User says "Yes, confirm my order"
        U->>Web: Explicit positive confirmation
        Web->>MCP: place_order(previewId, confirmed=true)
        MCP->>API: POST /api/orders
        API->>DB: Verify previewId, cartVersion, restaurant isOpen, diet/allergens, highValueConfirmed (>₹2000)
        API->>DB: Create Order (status=PLACED) & clear Cart
        API-->>Web: Order { id, status: "PLACED" }
        Web-->>U: Confirmation + Order ID for tracking
    end
```

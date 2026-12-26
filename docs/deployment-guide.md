# Twiggy Genie — Production Deployment Guide

This guide covers deploying Twiggy Genie from **GitHub** using **Neon** (PostgreSQL), **Render** (Commerce API and MCP Server), and **Vercel** (Genie Web App).

---

## 1. Deployment Topology

```mermaid
flowchart LR
    GH["GitHub Repository"] -->|"Auto-deploy"| VERCEL["Vercel: Genie Web App (apps/web)"]
    GH -->|"Auto-deploy"| RENDER_MCP["Render: Twiggy MCP Server (apps/mcp)"]
    GH -->|"Auto-deploy"| RENDER_API["Render: Commerce API (apps/api)"]
    VERCEL -->|"HTTPS + Bearer JWT (/mcp)"| RENDER_MCP
    VERCEL -->|"HTTPS (BFF REST)"| RENDER_API
    RENDER_MCP -->|"HTTPS + Bearer JWT"| RENDER_API
    RENDER_API -->|"Pooled SSL (DATABASE_URL)"| NEON[("Neon PostgreSQL")]
```

### Local Development vs. Production URLs

| Service | Local Development URL | Production URL Placeholder |
| :--- | :--- | :--- |
| Genie Web App (`apps/web`) | `http://localhost:3000` | `https://<your-web-app>.vercel.app` |
| Commerce API (`apps/api`) | `http://localhost:3001` | `https://<your-api-service>.onrender.com` |
| MCP Server (`apps/mcp`) | `http://localhost:3002/mcp` | `https://<your-mcp-service>.onrender.com/mcp` |

---

## 2. Step 1 — Push Repository to GitHub (Safely)

Verify `.gitignore` excludes all `.env`, `.env.local`, `apps/*/.env`, `apps/*/.env.local`, `node_modules/`, `dist/`, and `.next/` files before committing:

```powershell
git init
git status --ignored
git add .
git status
# Confirm NO .env or .env.local files appear in `git status`, then:
git commit -m "Prepare Twiggy Genie for production deployment"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## 3. Step 2 — Neon PostgreSQL & Migrations

1. Use your Neon project's **pooled** connection string (`?sslmode=require&pgbouncer=true&connect_timeout=15&pool_timeout=20`) as `DATABASE_URL`.
2. Use your Neon project's **direct** (non-pooled) connection string (`?sslmode=require`) as `DIRECT_URL`.
3. Run Prisma production migrations and (if needed) idempotent seeding against Neon:
   ```powershell
   npm run db:generate --workspace=@twiggy/api
   npm run db:migrate:deploy --workspace=@twiggy/api
   npm run db:seed --workspace=@twiggy/api
   ```

---

## 4. Step 3 — Deploy Twiggy Commerce API on Render (`apps/api`)

- **Root Directory**: `.` (monorepo root)
- **Build Command**:
  ```bash
  npm install && npm run build:shared && npm run db:generate --workspace=@twiggy/api && npm run build --workspace=@twiggy/api
  ```
- **Start Command**:
  ```bash
  npm run start --workspace=@twiggy/api
  ```
- **Port & Host Behavior**: Listens on `0.0.0.0` using `PORT` (provided by Render), falling back to `API_PORT`, then `3001`.
- **Health Check Path**: `/api/health` (returns HTTP `200` when PostgreSQL is reachable, `503` otherwise).

### Environment Variable Names (`apps/api`)

| Variable | Required | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | Set to `production`. |
| `PORT` | Platform-set | Automatically injected by Render. |
| `DATABASE_URL` | Yes | Neon pooled PostgreSQL connection string. |
| `DIRECT_URL` | Yes | Neon direct PostgreSQL connection string (migrations). |
| `INTERNAL_SERVICE_KEY` | Yes | Long random secret (`>= 12` chars). Must match `apps/mcp` if `TOKEN_SECRET` is omitted. |
| `TOKEN_SECRET` | Optional | Dedicated JWT signing secret (`>= 12` chars). If set, **must match** `apps/mcp`. |
| `TOKEN_TTL_SECONDS` | Optional | Defaults to `86400` (24 hours). |
| `CORS_ORIGINS` | Yes | Comma-separated allowed origins, e.g. `https://<your-web-app>.vercel.app`. |
| `TAX_RATE_PERCENT` | Optional | Defaults to `0`. |
| `DELIVERY_CHARGE_INR` | Optional | Defaults to `0`. |
| `ENFORCE_OPEN_HOURS` | Optional | Defaults to `true`. |

---

## 5. Step 4 — Deploy Twiggy MCP Server on Render (`apps/mcp`)

- **Root Directory**: `.` (monorepo root)
- **Build Command**:
  ```bash
  npm install && npm run build:shared && npm run build --workspace=@twiggy/api && npm run build --workspace=@twiggy/mcp
  ```
  *(Note: `@twiggy/mcp` imports `@twiggy/api/token`, so building `@twiggy/shared` and `@twiggy/api` first is required.)*
- **Start Command**:
  ```bash
  npm run start --workspace=@twiggy/mcp
  ```
- **Port & Host Behavior**: Listens on `0.0.0.0` using `PORT` (provided by Render), falling back to `MCP_PORT`, then `3002`.
- **Health Check Path**: `/health` (returns HTTP `200`). The Streamable HTTP MCP endpoint is `/mcp`.

### Environment Variable Names (`apps/mcp`)

| Variable | Required | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | Set to `production`. |
| `PORT` | Platform-set | Automatically injected by Render. |
| `COMMERCE_API_URL` | Yes | Deployed API base URL: `https://<your-api-service>.onrender.com`. |
| `INTERNAL_SERVICE_KEY` | Yes* | Must match `apps/api` (`>= 12` chars). (*Required if `TOKEN_SECRET` is not set.) |
| `TOKEN_SECRET` | Optional* | If set in `apps/api`, set the **exact same value** here. |
| `ALLOWED_ORIGINS` | Yes | Set to `https://<your-web-app>.vercel.app`. |
| `COMMERCE_TIMEOUT_MS` | Optional | Defaults to `10000`. |

---

## 6. Step 5 — Deploy Genie Web App on Vercel (`apps/web`)

- **Root Directory**: `apps/web` (or configure monorepo root build with `--workspace=@twiggy/web`)
  - **Recommended Vercel Root-of-Repo Settings**:
    - **Install Command**: `npm install`
    - **Build Command**: `npm run build:shared && npm run build --workspace=@twiggy/web`
    - **Output Directory**: `apps/web/.next`
- **Local / Self-Hosted Start Command**:
  ```bash
  npm run start --workspace=@twiggy/web
  ```
  (`next start` automatically reads `PORT` when provided and defaults to `3000` locally.)

### Environment Variable Names (`apps/web`)

| Variable | Required | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | Platform-set | `production` on Vercel. |
| `COMMERCE_API_URL` | Yes | Deployed API URL: `https://<your-api-service>.onrender.com` (server-side only). |
| `MCP_SERVER_URL` | Yes | Deployed MCP endpoint: `https://<your-mcp-service>.onrender.com/mcp` (server-side only). |
| `GROQ_API_KEY` | Yes | Your Groq API key (server-side only; never prefix with `NEXT_PUBLIC_`). |
| `GROQ_MODEL` | Optional | Defaults to `openai/gpt-oss-120b` (or set e.g. `llama-3.3-70b-versatile`). |
| `NEXT_PUBLIC_APP_NAME` | Optional | Display name (`Twiggy Genie`). |

---

## 7. Post-Deployment Verification Checklist

1. `GET https://<your-api-service>.onrender.com/api/health` returns `200` with `db: "connected"`.
2. `GET https://<your-mcp-service>.onrender.com/health` returns `200`.
3. Open `https://<your-web-app>.vercel.app` and verify:
   - Session cookie (`twiggy_session`) is set with `HttpOnly`, `SameSite=Lax`, and `Secure`.
   - Chat streams SSE responses and renders MCP Tool Activity Cards (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
   - Order preview, negative confirmation refusal, and explicit order confirmation work end-to-end.
4. Update `CORS_ORIGINS` (API) and `ALLOWED_ORIGINS` (MCP) if you add a custom domain later.

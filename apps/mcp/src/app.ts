import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CommerceApiError, CommerceClient } from "./client/commerce-client.js";
import type { McpEnv } from "./config/env.js";
import { createTwiggyMcpServer } from "./mcp/create-server.js";
import { requestLogger } from "./middleware/logger.js";
import { createRequireMcpAuth } from "./middleware/mcp-auth.js";
import type { McpAuthContext } from "./types/express.d.js";

interface ActiveSession {
  userId: string;
  auth: McpAuthContext;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  createdAt: Date;
}

export interface TwiggyMcpAppHandle {
  app: Express;
  closeAllSessions: () => Promise<void>;
  getSessionCount: () => number;
}

function getSessionIdHeader(req: Request): string | undefined {
  const raw = req.headers["mcp-session-id"];
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  return undefined;
}

/**
 * Express app factory mounting authenticated Streamable HTTP MCP at:
 *   POST   /mcp   (initialize session + JSON-RPC tool calls)
 *   GET    /mcp   (SSE server-to-client stream)
 *   DELETE /mcp   (terminate session)
 *
 * Every session is strictly bound to its authenticated userId so one user
 * can NEVER reuse or hijack another user's mcp-session-id.
 */
export function createMcpApp(env: McpEnv, commerceClient?: CommerceClient): TwiggyMcpAppHandle {
  const client = commerceClient ?? new CommerceClient(env.commerceApiUrl, env.commerceTimeoutMs);
  const requireMcpAuth = createRequireMcpAuth(env);
  const sessions = new Map<string, ActiveSession>();

  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.allowedOrigins,
      credentials: true,
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );
  app.use(express.json({ limit: "100kb" }));
  if (env.nodeEnv !== "test") {
    app.use(requestLogger);
  }

  // Liveness endpoint (no secrets exposed)
  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "twiggy-mcp-server",
      endpoint: "/mcp",
      activeSessions: sessions.size,
      timestamp: new Date().toISOString(),
    });
  });

  // POST /mcp — initialize or execute JSON-RPC messages
  app.post("/mcp", requireMcpAuth, async (req: Request, res: Response) => {
    const auth = req.mcpAuth!;
    const sessionId = getSessionIdHeader(req);

    try {
      if (sessionId) {
        const session = sessions.get(sessionId);
        if (!session) {
          res.status(404).json({
            jsonrpc: "2.0",
            error: { code: -32000, message: "MCP session not found or expired" },
            id: null,
          });
          return;
        }
        if (session.userId !== auth.userId) {
          res.status(403).json({
            jsonrpc: "2.0",
            error: { code: -32003, message: "Forbidden: session belongs to a different user" },
            id: null,
          });
          return;
        }
        // Keep the session's verified Bearer token fresh for the current caller
        session.auth = auth;
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!isInitializeRequest(req.body)) {
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "Bad Request: Missing MCP-Session-Id header or initialize payload",
          },
          id: null,
        });
        return;
      }

      // Layer 2 Auth: verify the user still exists in Twiggy Commerce API
      try {
        await client.getMe(auth.token);
      } catch (err) {
        if (err instanceof CommerceApiError && err.statusCode === 401) {
          res.status(401).json({
            jsonrpc: "2.0",
            error: { code: -32001, message: "Unauthorized: token rejected by Commerce API" },
            id: null,
          });
          return;
        }
        throw err;
      }

      let activeSession: ActiveSession;

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (newSessionId) => {
          sessions.set(newSessionId, activeSession);
        },
      });

      const server = createTwiggyMcpServer(client, () => activeSession.auth);
      activeSession = {
        userId: auth.userId,
        auth,
        server,
        transport,
        createdAt: new Date(),
      };

      transport.onclose = () => {
        if (transport.sessionId) {
          sessions.delete(transport.sessionId);
        }
      };

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("[mcp] POST /mcp error:", error instanceof Error ? error.message : "unknown error");
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        });
      }
    }
  });

  // GET /mcp — SSE stream for server-to-client notifications / reconnect
  app.get("/mcp", requireMcpAuth, async (req: Request, res: Response) => {
    const auth = req.mcpAuth!;
    const sessionId = getSessionIdHeader(req);

    if (!sessionId) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32600, message: "Bad Request: Missing MCP-Session-Id header" },
        id: null,
      });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session) {
      res.status(404).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "MCP session not found or expired" },
        id: null,
      });
      return;
    }
    if (session.userId !== auth.userId) {
      res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32003, message: "Forbidden: session belongs to a different user" },
        id: null,
      });
      return;
    }

    try {
      await session.transport.handleRequest(req, res);
    } catch (error) {
      console.error("[mcp] GET /mcp error:", error instanceof Error ? error.message : "unknown error");
      if (!res.headersSent) {
        res.status(500).send("Internal MCP stream error");
      }
    }
  });

  // DELETE /mcp — terminate active session cleanly
  app.delete("/mcp", requireMcpAuth, async (req: Request, res: Response) => {
    const auth = req.mcpAuth!;
    const sessionId = getSessionIdHeader(req);

    if (!sessionId) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32600, message: "Bad Request: Missing MCP-Session-Id header" },
        id: null,
      });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session) {
      res.status(404).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "MCP session not found or expired" },
        id: null,
      });
      return;
    }
    if (session.userId !== auth.userId) {
      res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32003, message: "Forbidden: session belongs to a different user" },
        id: null,
      });
      return;
    }

    try {
      await session.transport.handleRequest(req, res);
      sessions.delete(sessionId);
    } catch (error) {
      console.error("[mcp] DELETE /mcp error:", error instanceof Error ? error.message : "unknown error");
      if (!res.headersSent) {
        res.status(500).send("Internal error closing MCP session");
      }
    }
  });

  async function closeAllSessions() {
    const entries = [...sessions.values()];
    sessions.clear();
    await Promise.allSettled(entries.map((s) => s.transport.close()));
  }

  return {
    app,
    closeAllSessions,
    getSessionCount: () => sessions.size,
  };
}

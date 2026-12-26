import type { RequestHandler } from "express";
import { verifyAuthToken } from "@twiggy/api/token";
import type { McpEnv } from "../config/env.js";

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

/**
 * Authenticates every POST/GET/DELETE /mcp request by reusing apps/api's exact
 * HS256 JWT verification function (`verifyAuthToken` from `@twiggy/api/token`).
 *
 * Rejects missing, malformed, tampered, or expired tokens with HTTP 401.
 * Never logs or echoes token values.
 */
export function createRequireMcpAuth(env: McpEnv): RequestHandler {
  return (req, res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy-mcp"');
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Unauthorized: Missing Authorization: Bearer <token> header",
        },
        id: null,
      });
      return;
    }

    const payload = verifyAuthToken(token, env.tokenSecret);
    if (!payload) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy-mcp", error="invalid_token"');
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Unauthorized: Invalid or expired Bearer token",
        },
        id: null,
      });
      return;
    }

    req.mcpAuth = {
      userId: payload.sub,
      kind: payload.kind,
      token,
    };
    next();
  };
}

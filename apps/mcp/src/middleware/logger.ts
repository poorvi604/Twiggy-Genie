import type { RequestHandler } from "express";

/**
 * Safe request logger: logs method, path, status, and latency only.
 * Never logs Authorization headers, session tokens, or request bodies.
 */
export const requestLogger: RequestHandler = (req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - start;
    console.log(`[mcp] ${req.method} ${req.path} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
};

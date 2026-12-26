import type { RequestHandler } from "express";

/**
 * Lightweight request logger that never prints Authorization headers,
 * cookies, tokens, or request bodies.
 */
export const requestLogger: RequestHandler = (req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - start;
    console.log(`[api] ${req.method} ${req.path} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
};

import type { RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import type { AppEnv } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { verifyAuthToken } from "../lib/token.js";

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

/**
 * Requires a valid HS256 Bearer token and loads the authoritative User row
 * (including diet, allergens, budget, and ownership ID) from PostgreSQL.
 */
export function createRequireAuth(prisma: PrismaClient, env: AppEnv): RequestHandler {
  return async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Missing Authorization: Bearer <token> header");
    }

    const payload = verifyAuthToken(token, env.tokenSecret);
    if (!payload) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or expired Bearer token");
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      throw new AppError(401, "UNAUTHORIZED", "Authenticated user no longer exists");
    }

    req.user = user;
    next();
  };
}

/**
 * Optional auth middleware for catalog endpoints: attaches req.user when a
 * valid Bearer token is provided so responses can include personalized safety
 * flags, while still allowing public browsing.
 */
export function createOptionalAuth(prisma: PrismaClient, env: AppEnv): RequestHandler {
  return async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) return next();

    const payload = verifyAuthToken(token, env.tokenSecret);
    if (!payload) return next();

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (user) req.user = user;
    next();
  };
}

import type { RequestHandler } from "express";
import type { z } from "zod";

/**
 * Validates request body, query, or params with Zod and stores the parsed
 * value in `res.locals.validated` (safe with Express 5 read-only req.query).
 */
export function validateBody<T>(schema: z.ZodType<T>): RequestHandler {
  return (req, res, next) => {
    res.locals.validatedBody = schema.parse(req.body);
    next();
  };
}

export function validateQuery<T>(schema: z.ZodType<T>): RequestHandler {
  return (req, res, next) => {
    res.locals.validatedQuery = schema.parse(req.query);
    next();
  };
}

export function validateParams<T>(schema: z.ZodType<T>): RequestHandler {
  return (req, res, next) => {
    res.locals.validatedParams = schema.parse(req.params);
    next();
  };
}

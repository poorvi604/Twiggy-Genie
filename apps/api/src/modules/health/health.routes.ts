import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { withDbRetry } from "../../lib/prisma.js";

export function createHealthRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    try {
      // Retry once transparently if Neon/PgBouncer dropped an idle socket
      await withDbRetry(() => prisma.$queryRaw`SELECT 1`, 1);
      res.json({
        data: {
          status: "ok",
          service: "twiggy-commerce-api",
          database: "connected",
          timestamp: new Date().toISOString(),
        },
      });
    } catch {
      res.status(503).json({
        error: {
          code: "INTERNAL_ERROR",
          message: "Database connectivity check failed",
        },
      });
    }
  });

  return router;
}

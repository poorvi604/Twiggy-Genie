import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import {
  buildResilientDatabaseUrl,
  isClosedConnectionError,
  withDbRetry,
} from "../src/lib/prisma.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Neon PostgreSQL connection resilience", () => {
  it("adds pgbouncer and timeout parameters for Neon -pooler URLs without overriding explicit values", () => {
    const raw =
      "postgresql://user:pass@ep-demo-pooler.ap-south-1.aws.neon.tech/neondb?sslmode=require";
    const updated = new URL(buildResilientDatabaseUrl(raw)!);
    expect(updated.searchParams.get("pgbouncer")).toBe("true");
    expect(updated.searchParams.get("connect_timeout")).toBe("15");
    expect(updated.searchParams.get("pool_timeout")).toBe("20");
    expect(updated.searchParams.get("sslmode")).toBe("require");

    const custom =
      "postgresql://user:pass@ep-demo-pooler.ap-south-1.aws.neon.tech/neondb?sslmode=require&connect_timeout=30";
    const preserved = new URL(buildResilientDatabaseUrl(custom)!);
    expect(preserved.searchParams.get("connect_timeout")).toBe("30");
    expect(preserved.searchParams.get("pgbouncer")).toBe("true");
  });

  it("leaves non-Neon or non-pooled URLs unchanged", () => {
    const direct = "postgresql://user:pass@ep-demo.ap-south-1.aws.neon.tech/neondb?sslmode=require";
    expect(buildResilientDatabaseUrl(direct)).toBe(direct);

    const local = "postgresql://user:pass@localhost:5432/twiggy";
    expect(buildResilientDatabaseUrl(local)).toBe(local);
  });

  it("detects closed-connection errors and retries once cleanly", async () => {
    expect(isClosedConnectionError(new Error("Error { kind: Closed, cause: None }"))).toBe(true);
    expect(isClosedConnectionError({ code: "P1017", message: "Server has closed the connection." })).toBe(true);
    expect(isClosedConnectionError(new Error("Unique constraint failed"))).toBe(false);

    let attempts = 0;
    const result = await withDbRetry(async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error("Error in PostgreSQL connection: Error { kind: Closed, cause: None }");
      }
      return "ok";
    }, 1);

    expect(result).toBe("ok");
    expect(attempts).toBe(2);

    const nonTransient = vi.fn(async () => {
      throw new Error("Syntax error in SQL");
    });
    await expect(withDbRetry(nonTransient, 1)).rejects.toThrow("Syntax error in SQL");
    expect(nonTransient).toHaveBeenCalledTimes(1);
  });

  it("GET /api/health recovers transparently from a single idle closed-connection error", async () => {
    const prisma = createInMemoryPrisma();
    let calls = 0;
    (prisma as any).$queryRaw = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        throw new Error("Error in PostgreSQL connection: Error { kind: Closed, cause: None }");
      }
      return [{ "?column?": 1 }];
    });

    const app = createApp(prisma, createTestEnv());
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body.data.database).toBe("connected");
    expect(calls).toBe(2);
  });
});

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __twiggyPrisma?: PrismaClient;
};

/**
 * Enhances Neon pooled PostgreSQL URLs (-pooler.*.neon.tech) at runtime with
 * PgBouncer and cold-start timeout parameters if not already present.
 * Never logs or exposes the connection string.
 */
export function buildResilientDatabaseUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    const isNeonPooler =
      parsed.hostname.includes("neon.tech") && parsed.hostname.includes("-pooler");
    if (!isNeonPooler) return rawUrl;

    if (!parsed.searchParams.has("pgbouncer")) {
      parsed.searchParams.set("pgbouncer", "true");
    }
    if (!parsed.searchParams.has("connect_timeout")) {
      parsed.searchParams.set("connect_timeout", "15");
    }
    if (!parsed.searchParams.has("pool_timeout")) {
      parsed.searchParams.set("pool_timeout", "20");
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Detects transient Neon/PostgreSQL idle-close errors such as:
 * - Rust driver: `Error in PostgreSQL connection: Error { kind: Closed, cause: None }`
 * - Prisma error codes: P1017 (server closed connection), P1001 (cold-start timeout)
 */
export function isClosedConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown };
  if (err.code === "P1017" || err.code === "P1001") return true;
  if (typeof err.message === "string") {
    return (
      /kind:\s*Closed/i.test(err.message) ||
      /Server has closed the connection/i.test(err.message) ||
      /Connection reset by peer/i.test(err.message)
    );
  }
  return false;
}

/**
 * Retries a transient closed-connection database operation (e.g., Neon waking
 * up from idle or PgBouncer dropping an idle socket). Does NOT retry normal
 * query or constraint errors.
 */
export async function withDbRetry<T>(operation: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isClosedConnectionError(error)) {
        throw error;
      }
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

function createPrismaClient(): PrismaClient {
  const resilientUrl = buildResilientDatabaseUrl(process.env.DATABASE_URL);
  return new PrismaClient({
    ...(resilientUrl ? { datasources: { db: { url: resilientUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/**
 * Reuses a single PrismaClient instance across reloads in development
 * so we don't exhaust Neon connection limits.
 */
export const prisma = globalForPrisma.__twiggyPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__twiggyPrisma = prisma;
}

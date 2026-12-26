import { createHmac, timingSafeEqual } from "node:crypto";

export interface AuthTokenPayload {
  sub: string;
  kind: "eval" | "demo" | "user";
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlDecode(input: string): string {
  const padded = input.replaceAll("-", "+").replaceAll("_", "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLength), "base64").toString("utf8");
}

function computeSignature(data: string, secret: string): string {
  return base64UrlEncode(createHmac("sha256", secret).update(data).digest());
}

/**
 * Signs a standards-compliant HS256 JWT Bearer token using Node's built-in crypto.
 * Can be verified by both Twiggy Commerce API and Twiggy MCP Server.
 */
export function signAuthToken(
  userId: string,
  kind: AuthTokenPayload["kind"],
  secret: string,
  ttlSeconds: number
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: userId,
      kind,
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    } satisfies AuthTokenPayload)
  );
  const signingInput = `${header}.${payload}`;
  const signature = computeSignature(signingInput, secret);
  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 JWT Bearer token with constant-time signature comparison.
 * Returns null if malformed, tampered, or expired.
 */
export function verifyAuthToken(token: string, secret: string): AuthTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const expectedSig = computeSignature(`${headerB64}.${payloadB64}`, secret);
  const actualBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== "HS256") return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as Partial<AuthTokenPayload>;
    if (
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      (payload.kind !== "eval" && payload.kind !== "demo" && payload.kind !== "user") ||
      typeof payload.exp !== "number" ||
      typeof payload.iat !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp <= nowSec) return null;

    return payload as AuthTokenPayload;
  } catch {
    return null;
  }
}

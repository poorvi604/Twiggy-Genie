import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
const SALT_BYTES = 16;
const KEY_BYTES = 64;

/**
 * Hashes a plaintext password using Node.js crypto.scrypt with a random 16-byte salt.
 * Stored format: "<saltHex>:<derivedKeyHex>".
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const derived = (await scryptAsync(password, salt, KEY_BYTES)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using timingSafeEqual.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;

  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (expectedBuf.length !== KEY_BYTES) return false;

  const actualBuf = (await scryptAsync(password, salt, KEY_BYTES)) as Buffer;
  if (actualBuf.length !== expectedBuf.length) return false;

  return timingSafeEqual(actualBuf, expectedBuf);
}

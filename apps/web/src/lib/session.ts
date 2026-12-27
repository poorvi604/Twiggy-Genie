import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getWebEnv } from "./env";

export const SESSION_COOKIE_NAME = "twiggy_session";

export interface UserProfile {
  id: string;
  email: string;
  phone?: string | null;
  name: string;
  city: string | null;
  diet: "veg" | "egg" | "nonveg" | "jain" | null;
  allergens: string[];
  allergiesUnknown?: boolean;
  budget: number | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
}

export async function commerceFetch<T>(
  path: string,
  token: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data?: T; error?: { code?: string; message?: string; details?: unknown } }> {
  const { commerceApiUrl } = getWebEnv();
  const res = await fetch(`${commerceApiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const payload = (await res.json().catch(() => null)) as
    | { data?: T; error?: { code?: string; message?: string; details?: unknown } }
    | null;

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: payload?.error ?? { code: "INTERNAL_ERROR", message: `Request failed (${res.status})` },
    };
  }

  return {
    ok: true,
    status: res.status,
    data: payload?.data as T,
  };
}

async function provisionSessionToken(profile?: {
  diet?: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
}): Promise<string> {
  const { commerceApiUrl } = getWebEnv();
  const res = await fetch(`${commerceApiUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      profile: {
        diet: profile?.diet ?? "nonveg",
        allergens: profile?.allergens ?? [],
        ...(profile?.city ? { city: profile.city } : {}),
        ...(profile?.budget ? { budget: profile.budget } : {}),
        ...(profile?.address ? { address: profile.address } : {}),
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Unable to create session with Twiggy Commerce API (${res.status})`);
  }

  const data = (await res.json()) as { token: string };
  return data.token;
}

/**
 * Resolves an already-authenticated session from the HttpOnly twiggy_session cookie
 * without creating a guest user. Returns null when missing or invalid.
 */
export async function getAuthenticatedSession(): Promise<{
  token: string;
  user: UserProfile;
} | null> {
  const cookieStore = await cookies();
  const existingToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!existingToken) return null;

  const me = await commerceFetch<UserProfile>("/api/me", existingToken);
  if (!me.ok || !me.data) return null;

  return { token: existingToken, user: me.data };
}

/**
 * Resolves the current user's server-side Bearer token from an httpOnly cookie.
 * If missing or expired, transparently creates a new isolated user session
 * via Commerce API and marks `isNew = true` so the route attaches the cookie.
 */
export async function getOrCreateSession(): Promise<{
  token: string;
  user: UserProfile;
  isNew: boolean;
}> {
  const cookieStore = await cookies();
  const existingToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (existingToken) {
    const me = await commerceFetch<UserProfile>("/api/me", existingToken);
    if (me.ok && me.data) {
      return { token: existingToken, user: me.data, isNew: false };
    }
  }

  const token = await provisionSessionToken();
  const me = await commerceFetch<UserProfile>("/api/me", token);
  if (!me.ok || !me.data) {
    throw new Error("Failed to load newly provisioned user profile");
  }

  return { token, user: me.data, isNew: true };
}

export function attachSessionCookie(response: NextResponse, token: string): void {
  const { nodeEnv } = getWebEnv();
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: nodeEnv === "production",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const { nodeEnv } = getWebEnv();
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: nodeEnv === "production",
    path: "/",
    maxAge: 0,
  });
}

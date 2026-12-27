import { NextResponse } from "next/server";
import { getWebEnv } from "@/lib/env";
import { attachSessionCookie, type UserProfile } from "@/lib/session";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Invalid registration payload." } },
      { status: 400 }
    );
  }

  const { commerceApiUrl } = getWebEnv();
  const apiRes = await fetch(`${commerceApiUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const payload = (await apiRes.json().catch(() => null)) as {
    data?: { token: string; user: UserProfile };
    error?: { code?: string; message?: string; details?: unknown };
  } | null;

  if (!apiRes.ok || !payload?.data?.token) {
    return NextResponse.json(
      {
        error: payload?.error ?? {
          code: "REGISTRATION_FAILED",
          message: "Unable to create customer account.",
        },
      },
      { status: apiRes.status || 400 }
    );
  }

  // Keep JWT strictly inside HTTP-only cookie; never expose token to browser JS.
  const response = NextResponse.json({ data: { user: payload.data.user } }, { status: 201 });
  attachSessionCookie(response, payload.data.token);
  return response;
}

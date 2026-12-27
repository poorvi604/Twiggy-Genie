import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/session";

export async function POST() {
  const response = NextResponse.json({ data: { ok: true } }, { status: 200 });
  clearSessionCookie(response);
  return response;
}

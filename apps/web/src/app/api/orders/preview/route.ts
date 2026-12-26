import { NextResponse } from "next/server";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";

export async function POST(req: Request) {
  try {
    const session = await getOrCreateSession();
    const body = (await req.json()) as Record<string, unknown>;
    const result = await commerceFetch("/api/orders/preview", session.token, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data }, { status: 201 });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Preview error" } },
      { status: 502 }
    );
  }
}

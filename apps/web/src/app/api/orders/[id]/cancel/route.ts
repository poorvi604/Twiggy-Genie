import { NextResponse } from "next/server";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getOrCreateSession();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await commerceFetch(`/api/orders/${encodeURIComponent(id)}/cancel`, session.token, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Cancel order error" } },
      { status: 502 }
    );
  }
}

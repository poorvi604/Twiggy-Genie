import { NextResponse } from "next/server";
import { commerceFetch, getAuthenticatedSession } from "@/lib/session";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const result = await commerceFetch(
    `/api/orders/${encodeURIComponent(id)}/reorder`,
    session.token,
    { method: "POST" }
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ data: result.data });
}

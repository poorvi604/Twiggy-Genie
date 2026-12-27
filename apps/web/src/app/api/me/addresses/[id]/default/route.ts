import { NextResponse } from "next/server";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";
import type { CustomerAddressDto } from "../../route";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const session = await getOrCreateSession();
    const result = await commerceFetch<CustomerAddressDto>(
      `/api/me/addresses/${encodeURIComponent(id)}/default`,
      session.token,
      { method: "POST" }
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Failed to set default address" } },
      { status: 502 }
    );
  }
}

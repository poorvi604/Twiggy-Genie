import { NextResponse } from "next/server";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";
import type { CustomerAddressDto } from "../route";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Invalid address payload." } },
      { status: 400 }
    );
  }

  try {
    const session = await getOrCreateSession();
    const result = await commerceFetch<CustomerAddressDto>(
      `/api/me/addresses/${encodeURIComponent(id)}`,
      session.token,
      { method: "PATCH", body: JSON.stringify(body) }
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Failed to update address" } },
      { status: 502 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const session = await getOrCreateSession();
    const result = await commerceFetch<{ deleted: boolean; id: string }>(
      `/api/me/addresses/${encodeURIComponent(id)}`,
      session.token,
      { method: "DELETE" }
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Failed to delete address" } },
      { status: 502 }
    );
  }
}

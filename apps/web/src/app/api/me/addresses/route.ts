import { NextResponse } from "next/server";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";

export interface CustomerAddressDto {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
}

export async function GET() {
  try {
    const session = await getOrCreateSession();
    const result = await commerceFetch<CustomerAddressDto[]>("/api/me/addresses", session.token);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data ?? [] });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Failed to load addresses" } },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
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
    const result = await commerceFetch<CustomerAddressDto>("/api/me/addresses", session.token, {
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
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Failed to save address" } },
      { status: 502 }
    );
  }
}

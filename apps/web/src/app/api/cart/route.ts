import { NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, commerceFetch, getOrCreateSession } from "@/lib/session";

const CartMutateSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

export async function GET() {
  try {
    const session = await getOrCreateSession();
    const result = await commerceFetch("/api/cart", session.token);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Cart error" } },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const session = await getOrCreateSession();
    const body = CartMutateSchema.parse(await req.json());
    const result = await commerceFetch("/api/cart/items", session.token, {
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
      { error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid request" } },
      { status: 400 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getOrCreateSession();
    const body = CartMutateSchema.parse(await req.json());
    const result = await commerceFetch(`/api/cart/items/${encodeURIComponent(body.dishId)}`, session.token, {
      method: "PATCH",
      body: JSON.stringify({ quantity: body.quantity }),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid request" } },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await getOrCreateSession();
    const url = new URL(req.url);
    const dishId = url.searchParams.get("dishId");
    const target = dishId ? `/api/cart/items/${encodeURIComponent(dishId)}` : "/api/cart";
    const result = await commerceFetch(target, session.token, { method: "DELETE" });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const res = NextResponse.json({ data: result.data });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Cart clear failed" } },
      { status: 502 }
    );
  }
}

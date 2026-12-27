import { NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, commerceFetch, getOrCreateSession, type UserProfile } from "@/lib/session";

const ProfileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().min(10).max(20).optional(),
  email: z.string().trim().email().max(120).optional(),
  city: z.enum(["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"]).nullable().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "egg", "nonveg"]).nullable().optional(),
  allergens: z.array(z.string().trim().min(1)).optional(),
  allergiesSkipped: z.boolean().optional(),
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
  address: z.string().trim().min(5).max(300).nullable().optional(),
});

export async function GET() {
  try {
    const session = await getOrCreateSession();
    const res = NextResponse.json({ data: session.user });
    if (session.isNew) attachSessionCookie(res, session.token);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: error instanceof Error ? error.message : "Session error" } },
      { status: 502 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getOrCreateSession();
    const body = ProfileUpdateSchema.parse(await req.json());
    const result = await commerceFetch<UserProfile>("/api/me", session.token, {
      method: "PATCH",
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
      { error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid profile" } },
      { status: 400 }
    );
  }
}

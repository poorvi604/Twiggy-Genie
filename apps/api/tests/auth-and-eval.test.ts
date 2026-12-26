import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Health, auth & /api/eval/token", () => {
  const prisma = createInMemoryPrisma();
  const env = createTestEnv();
  const app = createApp(prisma, env);

  it("returns ok from GET /api/health", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.database).toBe("connected");
  });

  it("issues Bearer tokens for veg, jain, eggetarian, and nonveg via POST /api/eval/token", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"] as const) {
      const res = await request(app)
        .post("/api/eval/token")
        .send({ profile: { diet, allergens: ["Peanut"], city: "Delhi", budget: 500 } });
      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe("string");

      const meRes = await request(app)
        .get("/api/me")
        .set("Authorization", `Bearer ${res.body.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.diet).toBe(diet === "eggetarian" ? "egg" : diet);
      expect(meRes.body.data.allergens).toEqual(["peanut"]);
      expect(meRes.body.data.city).toBe("Delhi");
      expect(meRes.body.data.budget).toBe(500);
    }
  });

  it("rejects protected endpoints when Bearer token is missing or invalid", async () => {
    const noToken = await request(app).get("/api/cart");
    expect(noToken.status).toBe(401);

    const badToken = await request(app)
      .get("/api/cart")
      .set("Authorization", "Bearer not.a.real-token");
    expect(badToken.status).toBe(401);
  });

  it("isolates carts and orders strictly per authenticated user", async () => {
    const userA = await request(app)
      .post("/api/eval/token")
      .send({ profile: { diet: "nonveg", allergens: [], city: "Bengaluru" } });
    const userB = await request(app)
      .post("/api/eval/token")
      .send({ profile: { diet: "nonveg", allergens: [], city: "Bengaluru" } });

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${userA.body.token}`)
      .send({ dishId: "D0001", quantity: 1 });

    const previewA = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${userA.body.token}`)
      .send({ deliveryAddress: "12 MG Road, Bengaluru" });
    expect(previewA.status).toBe(201);

    const orderA = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${userA.body.token}`)
      .send({ previewId: previewA.body.data.previewId, confirmed: true });
    expect(orderA.status).toBe(201);

    // User B cannot see, cancel, or simulate User A's order
    const getByB = await request(app)
      .get(`/api/orders/${orderA.body.data.id}`)
      .set("Authorization", `Bearer ${userB.body.token}`);
    expect(getByB.status).toBe(404);

    const cancelByB = await request(app)
      .post(`/api/orders/${orderA.body.data.id}/cancel`)
      .set("Authorization", `Bearer ${userB.body.token}`);
    expect(cancelByB.status).toBe(404);

    const cartB = await request(app)
      .get("/api/cart")
      .set("Authorization", `Bearer ${userB.body.token}`);
    expect(cartB.body.data.items).toEqual([]);
  });
});

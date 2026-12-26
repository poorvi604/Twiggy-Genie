import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Cart management, pricing & backend safety gates", () => {
  async function getToken(app: ReturnType<typeof createApp>, profile: Record<string, unknown>) {
    const res = await request(app).post("/api/eval/token").send({ profile });
    expect(res.status).toBe(201);
    return res.body.token as string;
  }

  it("ignores spoofed client prices and uses authoritative DB price", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "veg", allergens: [], city: "Bengaluru" });

    const res = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 2, price: 1, total: 2 });

    expect(res.status).toBe(201);
    expect(res.body.data.items[0].unitPrice).toBe(343);
    expect(res.body.data.pricing.subtotal).toBe(686);
    expect(res.body.data.pricing.total).toBe(686);
  });

  it("computes taxes and delivery charges when configured via env", async () => {
    const app = createApp(
      createInMemoryPrisma(),
      createTestEnv({ taxRatePercent: 5, deliveryChargeInr: 40 })
    );
    const token = await getToken(app, { diet: "veg", allergens: [] });

    const res = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 }); // ₹343

    expect(res.status).toBe(201);
    expect(res.body.data.pricing.subtotal).toBe(343);
    expect(res.body.data.pricing.taxes).toBe(17); // Math.round(343 * 0.05)
    expect(res.body.data.pricing.deliveryCharges).toBe(40);
    expect(res.body.data.pricing.total).toBe(400);
  });

  it("blocks ordering from closed restaurant R013", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "nonveg", allergens: [] });

    const r013Menu = await request(app).get("/api/restaurants/R013/menu");
    const dishId = r013Menu.body.data.items[0].id;

    const res = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId, quantity: 1 });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("enforces dietary and conservative allergen restrictions in backend code", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());

    // D0002 is Chettinad Chicken (nonveg)
    const vegToken = await getToken(app, { diet: "veg", allergens: [] });
    const vegFail = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${vegToken}`)
      .send({ dishId: "D0002", quantity: 1 });
    expect(vegFail.status).toBe(422);
    expect(vegFail.body.error.code).toBe("DIET_CONFLICT");

    // D0001 is Masala Dosa (veg, jain_friendly: false)
    const jainToken = await getToken(app, { diet: "jain", allergens: [] });
    const jainFail = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${jainToken}`)
      .send({ dishId: "D0001", quantity: 1 });
    expect(jainFail.status).toBe(422);
    expect(jainFail.body.error.code).toBe("DIET_CONFLICT");

    // D0010 is Lemon Rice (peanut)
    const peanutToken = await getToken(app, { diet: "veg", allergens: ["peanut"] });
    const peanutFail = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${peanutToken}`)
      .send({ dishId: "D0010", quantity: 1 });
    expect(peanutFail.status).toBe(422);
    expect(peanutFail.body.error.code).toBe("ALLERGEN_CONFLICT");

    // Fish Fry has allergens: [] — conservative name check MUST still block it!
    const fishRes = await request(app).get("/api/dishes?q=Fish%20Fry&available=true&limit=1");
    const fishDishId = fishRes.body.data.items[0].id;
    const fishToken = await getToken(app, { diet: "nonveg", allergens: ["fish"] });
    const fishFail = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${fishToken}`)
      .send({ dishId: fishDishId, quantity: 1 });
    expect(fishFail.status).toBe(422);
    expect(fishFail.body.error.code).toBe("ALLERGEN_CONFLICT");
  });

  it("enforces single-restaurant cart rule and supports update/remove/clear", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "nonveg", allergens: [] });

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });

    // D0026 belongs to R002
    const otherRest = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0026", quantity: 1 });
    expect(otherRest.status).toBe(409);
    expect(otherRest.body.error.code).toBe("DIFFERENT_RESTAURANT");

    const updated = await request(app)
      .patch("/api/cart/items/D0001")
      .set("Authorization", `Bearer ${token}`)
      .send({ quantity: 3 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.itemCount).toBe(3);

    // Quantity 0 removes item and frees restaurant lock
    const removed = await request(app)
      .patch("/api/cart/items/D0001")
      .set("Authorization", `Bearer ${token}`)
      .send({ quantity: 0 });
    expect(removed.status).toBe(200);
    expect(removed.body.data.items).toEqual([]);
    expect(removed.body.data.restaurant).toBeNull();
  });
});

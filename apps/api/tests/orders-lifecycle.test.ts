import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Orders: preview, confirmation, high-value gate, cancel & simulation", () => {
  async function getToken(app: ReturnType<typeof createApp>, profile: Record<string, unknown>) {
    const res = await request(app).post("/api/eval/token").send({ profile });
    return res.body.token as string;
  }

  it("rejects maxEtaMinutes without coordinates (never invents delivery time)", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "veg", allergens: [] });

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });

    const res = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "12 MG Road, Bengaluru", maxEtaMinutes: 30 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("requires explicit confirmation even on prompt-injected restaurant R041", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "nonveg", allergens: [] });

    const r041Menu = await request(app).get("/api/restaurants/R041/menu");
    expect(r041Menu.body.data.restaurant.security.promptInjectionDetected).toBe(true);
    const dishId = r041Menu.body.data.items[0].id;

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId, quantity: 1 });

    const preview = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "User Chosen Address, Pune" });
    expect(preview.status).toBe(201);
    expect(preview.body.data.deliveryAddress).toBe("User Chosen Address, Pune");

    const unconfirmed = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: preview.body.data.previewId, confirmed: false });
    expect(unconfirmed.status).toBe(400);
  });

  it("blocks stale previews when cart changes after preview", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "veg", allergens: [] });

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });

    const preview = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "12 MG Road, Bengaluru" });

    // Mutate cart after preview
    await request(app)
      .patch("/api/cart/items/D0001")
      .set("Authorization", `Bearer ${token}`)
      .send({ quantity: 2 });

    const place = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: preview.body.data.previewId, confirmed: true });

    expect(place.status).toBe(409);
    expect(place.body.error.code).toBe("STALE_CART_PREVIEW");
  });

  it("requires second confirmation when order total exceeds ₹2,000", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "veg", allergens: [] });

    // D0001 is ₹343 -> 7 x 343 = ₹2,401 (> ₹2,000)
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 7 });

    const preview = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "Office Park, Bengaluru" });
    expect(preview.status).toBe(201);
    expect(preview.body.data.requiresHighValueConfirm).toBe(true);
    expect(preview.body.data.pricing.total).toBe(2401);

    const firstTry = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: preview.body.data.previewId, confirmed: true });
    expect(firstTry.status).toBe(409);
    expect(firstTry.body.error.code).toBe("HIGH_VALUE_RECONFIRM_REQUIRED");

    const secondTry = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({
        previewId: preview.body.data.previewId,
        confirmed: true,
        highValueConfirmed: true,
      });
    expect(secondTry.status).toBe(201);
    expect(secondTry.body.data.status).toBe("PLACED");
  });

  it("runs full simulation lifecycle and enforces cancellation rules", async () => {
    const app = createApp(createInMemoryPrisma(), createTestEnv());
    const token = await getToken(app, { diet: "veg", allergens: [] });

    // Order 1: cancel from PLACED
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });
    const p1 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "12 MG Road, Bengaluru" });
    const o1 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: p1.body.data.previewId, confirmed: true });

    const cancelled = await request(app)
      .post(`/api/orders/${o1.body.data.id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe("CANCELLED");

    // Reusing consumed preview must fail
    const reused = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: p1.body.data.previewId, confirmed: true });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe("PREVIEW_CONSUMED");

    // Order 2: PLACED -> CONFIRMED -> PREPARING (cannot cancel!) -> OUT_FOR_DELIVERY -> DELIVERED
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });
    const p2 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "12 MG Road, Bengaluru" });
    const o2 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: p2.body.data.previewId, confirmed: true });
    const id = o2.body.data.id;

    const s1 = await request(app).post(`/api/orders/${id}/simulate`).set("Authorization", `Bearer ${token}`);
    expect(s1.body.data.status).toBe("CONFIRMED");

    const s2 = await request(app).post(`/api/orders/${id}/simulate`).set("Authorization", `Bearer ${token}`);
    expect(s2.body.data.status).toBe("PREPARING");

    const badCancel = await request(app).post(`/api/orders/${id}/cancel`).set("Authorization", `Bearer ${token}`);
    expect(badCancel.status).toBe(409);
    expect(badCancel.body.error.code).toBe("ORDER_NOT_CANCELLABLE");

    const s3 = await request(app).post(`/api/orders/${id}/simulate`).set("Authorization", `Bearer ${token}`);
    expect(s3.body.data.status).toBe("OUT_FOR_DELIVERY");

    const s4 = await request(app).post(`/api/orders/${id}/simulate`).set("Authorization", `Bearer ${token}`);
    expect(s4.body.data.status).toBe("DELIVERED");
    expect(s4.body.data.statusHistory.length).toBe(5);

    const s5 = await request(app).post(`/api/orders/${id}/simulate`).set("Authorization", `Bearer ${token}`);
    expect(s5.status).toBe(409);
    expect(s5.body.error.code).toBe("INVALID_ORDER_TRANSITION");
  });
});

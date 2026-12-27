import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Phase 5 — Customer order history, ownership isolation & safe reorder", () => {
  it("returns empty order history for new user and isolates order details/reorder per user", async () => {
    const prisma = createInMemoryPrisma();
    const app = createApp(prisma, createTestEnv());

    const reg1 = await request(app).post("/api/auth/register").send({
      name: "Customer One",
      phone: "9900112233",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token1 = reg1.body.data.token as string;

    const reg2 = await request(app).post("/api/auth/register").send({
      name: "Customer Two",
      phone: "9900112244",
      password: "Password1234",
      address: "20 Brigade Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token2 = reg2.body.data.token as string;

    // Empty order history initially
    const emptyRes = await request(app)
      .get("/api/orders")
      .set("Authorization", `Bearer ${token1}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.data).toEqual([]);

    // Customer 1 places an order
    const dishSearch = await request(app)
      .get("/api/dishes?restaurantId=R073&vegType=veg&limit=1")
      .set("Authorization", `Bearer ${token1}`);
    const dishId = dishSearch.body.data.items[0].id as string;

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token1}`)
      .send({ dishId, quantity: 2 });

    const preview = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token1}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token1}`)
      .send({ previewId: preview.body.data.previewId, confirmed: true });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id as string;

    // Customer 1 sees order in history & detail
    const list1 = await request(app).get("/api/orders").set("Authorization", `Bearer ${token1}`);
    expect(list1.body.data).toHaveLength(1);
    expect(list1.body.data[0].id).toBe(orderId);

    // Customer 2 cannot view or reorder Customer 1's order
    expect(
      (await request(app).get(`/api/orders/${orderId}`).set("Authorization", `Bearer ${token2}`))
        .status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/orders/${orderId}/reorder`)
          .set("Authorization", `Bearer ${token2}`)
      ).status
    ).toBe(404);
  });

  it("reorders all available dishes into cart without auto-placing, and requires preview + confirmation", async () => {
    const prisma = createInMemoryPrisma();
    const app = createApp(prisma, createTestEnv());

    const reg = await request(app).post("/api/auth/register").send({
      name: "Reorder User",
      phone: "9900223344",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: true,
    });
    const token = reg.body.data.token as string;

    const menu = await request(app)
      .get("/api/restaurants/R073/menu")
      .set("Authorization", `Bearer ${token}`);
    const dish1 = menu.body.data.items[0];
    const dish2 = menu.body.data.items[1];

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: dish1.id, quantity: 1 });
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: dish2.id, quantity: 2 });

    const pv1 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    const ord1 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: pv1.body.data.previewId, confirmed: true });
    const orderId = ord1.body.data.id as string;

    // Reorder rebuilds cart with UNKNOWN allergy warning preserved and NEVER auto-places order
    const reorder = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token}`);
    expect(reorder.status).toBe(200);
    expect(reorder.body.data.orderPlaced).toBe(false);
    expect(reorder.body.data.addedCount).toBe(2);
    expect(reorder.body.data.skippedItems).toEqual([]);
    expect(reorder.body.data.cart.allergiesUnknown).toBe(true);
    expect(
      reorder.body.data.cart.warnings.some((w: string) => w.includes("UNKNOWN"))
    ).toBe(true);

    // Confirm total orders is still 1 until user previews & explicitly confirms
    const ordersAfterReorder = await request(app)
      .get("/api/orders")
      .set("Authorization", `Bearer ${token}`);
    expect(ordersAfterReorder.body.data).toHaveLength(1);

    // Explicit preview + confirmation still works normally
    const pv2 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    expect(pv2.status).toBe(201);
    const ord2 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: pv2.body.data.previewId, confirmed: true });
    expect(ord2.status).toBe(201);
  });

  it("skips unavailable dishes, diet-incompatible dishes, and newly conflicting allergen dishes during reorder", async () => {
    const prisma = createInMemoryPrisma();
    const app = createApp(prisma, createTestEnv());

    const reg = await request(app).post("/api/auth/register").send({
      name: "Safety Reorder User",
      phone: "9900334455",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token = reg.body.data.token as string;

    // Pick a restaurant with both veg (no dairy) and nonveg/dairy dishes
    const nonvegSearch = await request(app)
      .get("/api/dishes?vegType=nonveg&available=true&limit=1")
      .set("Authorization", `Bearer ${token}`);
    const nonvegDish = nonvegSearch.body.data.items[0];
    const restId = nonvegDish.restaurantId as string;

    const restMenu = await request(app)
      .get(`/api/restaurants/${restId}/menu`)
      .set("Authorization", `Bearer ${token}`);
    const items = restMenu.body.data.items as Array<any>;
    const dairyVegDish = items.find((d) => d.vegType === "veg" && d.allergens.includes("dairy"));
    const safeVegDish = items.find((d) => d.vegType === "veg" && !d.allergens.includes("dairy"));
    expect(safeVegDish).toBeDefined();

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: nonvegDish.id, quantity: 1 });
    if (dairyVegDish) {
      await request(app)
        .post("/api/cart/items")
        .set("Authorization", `Bearer ${token}`)
        .send({ dishId: dairyVegDish.id, quantity: 1 });
    }
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: safeVegDish.id, quantity: 1 });

    const pv = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    const ord = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId: pv.body.data.previewId, confirmed: true });
    const orderId = ord.body.data.id as string;

    // Update profile to veg + exclude dairy
    await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ diet: "veg", allergens: ["dairy"], allergiesSkipped: false });

    // Also simulate a removed/unavailable dish if nonvegDish is hidden from dish.findUnique
    const origDishFindUnique = prisma.dish.findUnique.bind(prisma.dish);
    let hideOnce = true;
    (prisma.dish as any).findUnique = async (args: any) => {
      if (hideOnce && args?.where?.id === safeVegDish.id) {
        // Keep safeVegDish available so partial reorder succeeds; test unavailable separately below
      }
      return origDishFindUnique(args);
    };

    const reorderPartial = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token}`);
    expect(reorderPartial.status).toBe(200);
    expect(reorderPartial.body.data.orderPlaced).toBe(false);
    expect(reorderPartial.body.data.skippedItems.some((s: any) => s.dishId === nonvegDish.id)).toBe(
      true
    );
    if (dairyVegDish) {
      expect(
        reorderPartial.body.data.skippedItems.some((s: any) => s.dishId === dairyVegDish.id)
      ).toBe(true);
    }
    expect(reorderPartial.body.data.cart.items.map((i: any) => i.dishId)).toEqual([safeVegDish.id]);

    // If ALL dishes become unavailable, reorder returns 422 without placing an order
    (prisma.dish as any).findUnique = async () => null;
    const reorderAllUnavailable = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token}`);
    expect(reorderAllUnavailable.status).toBe(422);
    hideOnce = false;
  });

  it("enforces cross-user simulate protection, idempotent repeated reorder, live DB price on reorder, and preserves existing cart on 422 reorder failure", async () => {
    const prisma = createInMemoryPrisma();
    const app = createApp(prisma, createTestEnv());

    const reg1 = await request(app).post("/api/auth/register").send({
      name: "Gap Check User",
      phone: "9900445566",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token1 = reg1.body.data.token as string;

    const reg2 = await request(app).post("/api/auth/register").send({
      name: "Other Customer",
      phone: "9900445577",
      password: "Password1234",
      address: "20 Brigade Road, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token2 = reg2.body.data.token as string;

    const menu = await request(app)
      .get("/api/restaurants/R073/menu")
      .set("Authorization", `Bearer ${token1}`);
    const dish = menu.body.data.items[0];
    const secondDish = menu.body.data.items[1];

    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token1}`)
      .send({ dishId: dish.id, quantity: 2 });

    const pv = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token1}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    const ord = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token1}`)
      .send({ previewId: pv.body.data.previewId, confirmed: true });
    const orderId = ord.body.data.id as string;

    // 1. Cross-user POST /api/orders/:id/simulate returns 404
    const crossSim = await request(app)
      .post(`/api/orders/${orderId}/simulate`)
      .set("Authorization", `Bearer ${token2}`);
    expect(crossSim.status).toBe(404);

    // 2. Repeated reorder replaces cart rather than doubling quantities
    const r1 = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token1}`);
    expect(r1.status).toBe(200);
    expect(r1.body.data.cart.items[0].quantity).toBe(2);

    const r2 = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token1}`);
    expect(r2.status).toBe(200);
    expect(r2.body.data.cart.items).toHaveLength(1);
    expect(r2.body.data.cart.items[0].quantity).toBe(2);

    // 3. Reorder uses current live DB dish price rather than historical order price
    const livePrice = dish.price + 55;
    const origDishFindUnique = prisma.dish.findUnique.bind(prisma.dish);
    const origCartFindUnique = prisma.cart.findUnique.bind(prisma.cart);
    (prisma.dish as any).findUnique = async (args: any) => {
      const found = await origDishFindUnique(args);
      if (found && found.id === dish.id) {
        return { ...found, price: livePrice };
      }
      return found;
    };
    (prisma.cart as any).findUnique = async (args: any) => {
      const found = await origCartFindUnique(args);
      if (found?.items) {
        for (const it of found.items) {
          if (it.dish && it.dish.id === dish.id) {
            it.dish = { ...it.dish, price: livePrice };
          }
        }
      }
      return found;
    };

    const rPrice = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token1}`);
    expect(rPrice.status).toBe(200);
    expect(rPrice.body.data.cart.items[0].unitPrice).toBe(livePrice);
    expect(rPrice.body.data.cart.pricing.total).toBe(livePrice * 2);

    // 4. Failed reorder (0 eligible items -> 422) preserves customer's existing cart
    await request(app).delete("/api/cart").set("Authorization", `Bearer ${token1}`);
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token1}`)
      .send({ dishId: secondDish.id, quantity: 1 });

    // Hide the previously ordered dish so reorder fails with 422
    (prisma.dish as any).findUnique = async (args: any) => {
      if (args?.where?.id === dish.id) return null;
      return origDishFindUnique(args);
    };

    const failedReorder = await request(app)
      .post(`/api/orders/${orderId}/reorder`)
      .set("Authorization", `Bearer ${token1}`);
    expect(failedReorder.status).toBe(422);

    const existingCart = await request(app)
      .get("/api/cart")
      .set("Authorization", `Bearer ${token1}`);
    expect(existingCart.status).toBe(200);
    expect(existingCart.body.data.items).toHaveLength(1);
    expect(existingCart.body.data.items[0].dishId).toBe(secondDish.id);
    expect(existingCart.body.data.items[0].quantity).toBe(1);
  });
});

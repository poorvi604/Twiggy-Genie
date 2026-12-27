import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Phase 4 — Food safety & automatic customer personalization", () => {
  const prisma = createInMemoryPrisma();
  const env = createTestEnv();
  const app = createApp(prisma, env);

  it("automatically applies saved city, diet, budget, and allergens on restaurant, menu, and dish discovery without relaxing diet", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "Priya Menon",
      phone: "9811122233",
      password: "Password1234",
      address: "12 Indiranagar, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: false,
      allergens: ["peanut"],
      budget: 250,
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.token as string;

    // 1. Saved city applied automatically to GET /api/restaurants
    const restRes = await request(app)
      .get("/api/restaurants")
      .set("Authorization", `Bearer ${token}`);
    expect(restRes.status).toBe(200);
    expect(restRes.body.data.items.length).toBeGreaterThan(0);
    expect(restRes.body.data.items.every((r: any) => r.city === "Bengaluru")).toBe(true);

    // 2. Saved diet cannot be relaxed by query (?diet=nonveg still enforces veg)
    const menuRes = await request(app)
      .get("/api/restaurants/R073/menu?diet=nonveg")
      .set("Authorization", `Bearer ${token}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.data.appliedFilters.diet).toBe("veg");
    expect(menuRes.body.data.items.every((d: any) => d.vegType === "veg")).toBe(true);

    // 3. Saved budget & city & allergen applied automatically in GET /api/dishes
    const dishRes = await request(app)
      .get("/api/dishes")
      .set("Authorization", `Bearer ${token}`);
    expect(dishRes.status).toBe(200);
    expect(dishRes.body.data.appliedFilters.maxPrice).toBe(250);
    expect(dishRes.body.data.items.every((d: any) => d.price <= 250 && d.vegType === "veg")).toBe(true);
    expect(dishRes.body.data.items.every((d: any) => d.restaurant.city === "Bengaluru")).toBe(true);
  });

  it("enforces veg, eggetarian, jain, and nonveg dietary rules in backend", async () => {
    const jainRes = await request(app)
      .post("/api/eval/token")
      .send({ profile: { diet: "jain", allergens: [], city: "Mumbai" } });
    const eggRes = await request(app)
      .post("/api/eval/token")
      .send({ profile: { diet: "eggetarian", allergens: [], city: "Bengaluru" } });
    const nonvegRes = await request(app)
      .post("/api/eval/token")
      .send({ profile: { diet: "nonveg", allergens: [], city: "Bengaluru" } });

    const jainMenu = await request(app)
      .get("/api/restaurants/R074/menu")
      .set("Authorization", `Bearer ${jainRes.body.token}`);
    expect(jainMenu.body.data.items.length).toBeGreaterThan(0);
    expect(
      jainMenu.body.data.items.every((d: any) => d.jainFriendly === true && d.vegType === "veg")
    ).toBe(true);

    const eggDishes = await request(app)
      .get("/api/dishes?limit=50")
      .set("Authorization", `Bearer ${eggRes.body.token}`);
    expect(
      eggDishes.body.data.items.every((d: any) => d.vegType === "veg" || d.vegType === "egg")
    ).toBe(true);

    const nonvegDishes = await request(app)
      .get("/api/dishes?limit=50")
      .set("Authorization", `Bearer ${nonvegRes.body.token}`);
    expect(nonvegDishes.body.data.items.length).toBeGreaterThan(0);
  });

  it("preserves UNKNOWN allergy status when skipped and never treats missing allergen info as verified safe", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "Skipped Allergy User",
      phone: "9822233344",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: true,
    });
    const token = reg.body.data.token as string;

    const menuRes = await request(app)
      .get("/api/restaurants/R073/menu")
      .set("Authorization", `Bearer ${token}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.data.appliedFilters.allergiesUnknown).toBe(true);
    const firstDish = menuRes.body.data.items[0];
    expect(firstDish.safety.allergenStatus).toBe("UNKNOWN");
    expect(firstDish.safety.note).toContain("UNKNOWN");

    // Add dish -> cart & preview both carry UNKNOWN warning
    const addRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: firstDish.id, quantity: 1 });
    expect(addRes.status).toBe(201);
    expect(addRes.body.data.allergiesUnknown).toBe(true);
    expect(addRes.body.data.warnings.some((w: string) => w.includes("UNKNOWN"))).toBe(true);

    const previewRes = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    expect(previewRes.status).toBe(201);
    expect(previewRes.body.data.warnings.some((w: string) => w.includes("UNKNOWN"))).toBe(true);
  });

  it("revalidates profile changes at add-to-cart, preview, and place-order stages", async () => {
    // Register with no diet/allergen restrictions, add a dish, preview it, then update profile to conflict
    const reg = await request(app).post("/api/auth/register").send({
      name: "Dynamic Profile User",
      phone: "9833344455",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const token = reg.body.data.token as string;

    // Find a nonveg dish at an open restaurant
    const dishSearch = await request(app)
      .get("/api/dishes?vegType=nonveg&available=true&limit=1")
      .set("Authorization", `Bearer ${token}`);
    const nonvegDishId = dishSearch.body.data.items[0].id as string;

    const addOk = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: nonvegDishId, quantity: 1 });
    expect(addOk.status).toBe(201);

    const previewOk = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    expect(previewOk.status).toBe(201);
    const previewId = previewOk.body.data.previewId as string;

    // User updates profile to vegetarian -> place_order must immediately reject!
    await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ diet: "veg" });

    const previewBlocked = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({ deliveryAddress: "10 MG Road, Bengaluru" });
    expect(previewBlocked.status).toBe(422);

    const placeBlocked = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ previewId, confirmed: true });
    expect(placeBlocked.status).toBe(422);
  });

  it("revalidates diet, allergens, and restaurant availability on cart quantity updates (>0) while always allowing removal (0)", async () => {
    // 1. Diet conflict on PATCH quantity > 0, removal allowed
    const regDiet = await request(app).post("/api/auth/register").send({
      name: "Cart Diet Patch User",
      phone: "9844455566",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const tokenDiet = regDiet.body.data.token as string;
    const nonvegSearch = await request(app)
      .get("/api/dishes?vegType=nonveg&available=true&limit=1")
      .set("Authorization", `Bearer ${tokenDiet}`);
    const nonvegDishId = nonvegSearch.body.data.items[0].id as string;

    expect(
      (
        await request(app)
          .post("/api/cart/items")
          .set("Authorization", `Bearer ${tokenDiet}`)
          .send({ dishId: nonvegDishId, quantity: 1 })
      ).status
    ).toBe(201);

    await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${tokenDiet}`)
      .send({ diet: "veg" });

    const patchDietFail = await request(app)
      .patch(`/api/cart/items/${nonvegDishId}`)
      .set("Authorization", `Bearer ${tokenDiet}`)
      .send({ quantity: 2 });
    expect(patchDietFail.status).toBe(422);
    expect(patchDietFail.body.error.code).toBe("DIET_CONFLICT");

    const removeDietOk = await request(app)
      .patch(`/api/cart/items/${nonvegDishId}`)
      .set("Authorization", `Bearer ${tokenDiet}`)
      .send({ quantity: 0 });
    expect(removeDietOk.status).toBe(200);
    expect(removeDietOk.body.data.items).toEqual([]);

    // 2. Allergen conflict on PATCH quantity > 0, removal allowed
    const regAllergy = await request(app).post("/api/auth/register").send({
      name: "Cart Allergy Patch User",
      phone: "9855566677",
      password: "Password1234",
      address: "10 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "nonveg",
      allergiesSkipped: false,
      allergens: [],
    });
    const tokenAllergy = regAllergy.body.data.token as string;
    const allOpenDishes = await request(app)
      .get("/api/dishes?available=true&limit=50")
      .set("Authorization", `Bearer ${tokenAllergy}`);
    const dairyDish = allOpenDishes.body.data.items.find(
      (d: any) => Array.isArray(d.allergens) && d.allergens.includes("dairy")
    );
    expect(dairyDish).toBeDefined();

    expect(
      (
        await request(app)
          .post("/api/cart/items")
          .set("Authorization", `Bearer ${tokenAllergy}`)
          .send({ dishId: dairyDish.id, quantity: 1 })
      ).status
    ).toBe(201);

    await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${tokenAllergy}`)
      .send({ allergens: ["dairy"], allergiesSkipped: false });

    const patchAllergyFail = await request(app)
      .patch(`/api/cart/items/${dairyDish.id}`)
      .set("Authorization", `Bearer ${tokenAllergy}`)
      .send({ quantity: 3 });
    expect(patchAllergyFail.status).toBe(422);
    expect(patchAllergyFail.body.error.code).toBe("ALLERGEN_CONFLICT");

    const removeAllergyOk = await request(app)
      .delete(`/api/cart/items/${dairyDish.id}`)
      .set("Authorization", `Bearer ${tokenAllergy}`);
    expect(removeAllergyOk.status).toBe(200);
    expect(removeAllergyOk.body.data.items).toEqual([]);

    // 3. Restaurant closed after item added -> PATCH quantity > 0 rejected, removal allowed
    const localPrisma = createInMemoryPrisma();
    const localApp = createApp(localPrisma, env);
    const closedTestTokenRes = await request(localApp)
      .post("/api/eval/token")
      .send({ profile: { diet: "nonveg", allergens: [], city: "Bengaluru" } });
    const closedToken = closedTestTokenRes.body.token as string;

    const openDishes = await request(localApp)
      .get("/api/dishes?available=true&limit=1")
      .set("Authorization", `Bearer ${closedToken}`);
    const dishToLock = openDishes.body.data.items[0];

    expect(
      (
        await request(localApp)
          .post("/api/cart/items")
          .set("Authorization", `Bearer ${closedToken}`)
          .send({ dishId: dishToLock.id, quantity: 1 })
      ).status
    ).toBe(201);

    // Simulate restaurant closing after item entered cart
    const origFindUnique = localPrisma.cart.findUnique.bind(localPrisma.cart);
    (localPrisma.cart as any).findUnique = async (args: any) => {
      const found = await origFindUnique(args);
      if (found?.restaurant) {
        found.restaurant.isOpen = false;
      }
      return found;
    };

    const patchClosedFail = await request(localApp)
      .patch(`/api/cart/items/${dishToLock.id}`)
      .set("Authorization", `Bearer ${closedToken}`)
      .send({ quantity: 2 });
    expect(patchClosedFail.status).toBe(409);
    expect(patchClosedFail.body.error.code).toBe("RESTAURANT_CLOSED");

    const removeClosedOk = await request(localApp)
      .patch(`/api/cart/items/${dishToLock.id}`)
      .set("Authorization", `Bearer ${closedToken}`)
      .send({ quantity: 0 });
    expect(removeClosedOk.status).toBe(200);
    expect(removeClosedOk.body.data.items).toEqual([]);
  });
});

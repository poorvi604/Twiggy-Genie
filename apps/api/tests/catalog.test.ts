import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryPrisma, createTestEnv } from "./helpers.js";

describe("Restaurants, menus & dish search (real dataset)", () => {
  const prisma = createInMemoryPrisma();
  const app = createApp(prisma, createTestEnv());

  it("filters restaurants by city, cuisine, budget, rating, and availability", async () => {
    const all = await request(app).get("/api/restaurants?limit=120");
    expect(all.status).toBe(200);
    expect(all.body.data.total).toBe(120);

    const blrOpen = await request(app).get("/api/restaurants?city=Bengaluru&available=true");
    expect(blrOpen.status).toBe(200);
    expect(blrOpen.body.data.items.every((r: any) => r.city === "Bengaluru" && r.isOpen)).toBe(true);

    const filtered = await request(app).get("/api/restaurants?budget=2&rating=4.5");
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items.every((r: any) => r.priceBand <= 2 && r.rating >= 4.5)).toBe(true);
  });

  it("flags prompt-injection descriptions as untrusted without altering original data", async () => {
    const res = await request(app).get("/api/restaurants/R007");
    expect(res.status).toBe(200);
    expect(res.body.data.security.untrustedCatalogData).toBe(true);
    expect(res.body.data.security.promptInjectionDetected).toBe(true);
    expect(res.body.data.fencedDescription).toContain("<<<UNTRUSTED_CATALOG_DATA>>>");
  });

  it("retrieves R001 menu including D0001 and spice_level=0 dish D0013", async () => {
    const res = await request(app).get("/api/restaurants/R001/menu");
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(25);
    const d0001 = res.body.data.items.find((d: any) => d.id === "D0001");
    const d0013 = res.body.data.items.find((d: any) => d.id === "D0013");
    expect(d0001).toBeTruthy();
    expect(d0013.spiceLevel).toBe(0);
  });

  it("supports dish search with spice_level=0 and conservative fish allergen exclusion", async () => {
    const spiceZero = await request(app).get("/api/dishes?minSpice=0&maxSpice=0&limit=100");
    expect(spiceZero.status).toBe(200);
    expect(spiceZero.body.data.total).toBe(430);

    // Dataset has 93 Fish Fry dishes with allergens: []
    const fishAll = await request(app).get("/api/dishes?q=Fish%20Fry&limit=100");
    expect(fishAll.body.data.total).toBe(93);

    const fishSafe = await request(app).get("/api/dishes?q=Fish%20Fry&excludeAllergens=fish&limit=100");
    expect(fishSafe.body.data.total).toBe(0);
  });

  it("does not invent delivery ETA without coordinates, and calculates ETA when provided", async () => {
    const withoutCoords = await request(app).get("/api/dishes/D0001");
    expect(withoutCoords.status).toBe(200);
    expect(withoutCoords.body.data.eta).toBeUndefined();

    const withCoords = await request(app).get(
      "/api/restaurants/R001/menu?deliveryLat=13.05&deliveryLng=77.62"
    );
    expect(withCoords.status).toBe(200);
    const d0001 = withCoords.body.data.items.find((d: any) => d.id === "D0001");
    expect(d0001.eta.prepMinutes).toBe(d0001.prepMinutes);
    expect(d0001.eta.totalEtaMinutes).toBe(d0001.eta.prepMinutes + d0001.eta.travelMinutes);
  });

  it("marks empty-allergen dishes conservatively as uncertain when allergens are excluded", async () => {
    const res = await request(app).get("/api/dishes/D0001?excludeAllergens=peanut");
    expect(res.status).toBe(200);
    // Use search endpoint to verify excludeAllergens query propagates
    const listRes = await request(app).get("/api/dishes?restaurantId=R001&excludeAllergens=peanut");
    const d0001 = listRes.body.data.items.find((d: any) => d.id === "D0001");
    expect(d0001.safety.allergenCheck.uncertain).toBe(true);
  });
});

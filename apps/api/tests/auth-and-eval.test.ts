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

  it("registers a customer, enforces unique phone & mandatory fields, preserves skipped allergies as unknown, and logs in with phone or email", async () => {
    // Missing/invalid mandatory fields
    const badReg = await request(app).post("/api/auth/register").send({
      name: "A",
      phone: "123",
      password: "short",
      address: "12",
      city: "Jaipur", // Unsupported city
    });
    expect(badReg.status).toBe(400);

    // Register with skipped allergies (allergiesUnknown = true)
    const regRes = await request(app).post("/api/auth/register").send({
      name: "Aarav Sharma",
      phone: "+91 98765 43210",
      email: "aarav@example.com",
      password: "StrongPassword123",
      address: "12 MG Road, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergiesSkipped: true,
      budget: 500,
    });
    expect(regRes.status).toBe(201);
    expect(typeof regRes.body.data.token).toBe("string");
    expect(regRes.body.data.user.phone).toBe("+919876543210");
    expect(regRes.body.data.user.allergiesUnknown).toBe(true);
    expect(regRes.body.data.user.passwordHash).toBeUndefined();

    // Duplicate phone number rejected
    const dupPhone = await request(app).post("/api/auth/register").send({
      name: "Duplicate User",
      phone: "+919876543210",
      password: "StrongPassword123",
      address: "14 Residency Road, Bengaluru",
      city: "Bengaluru",
    });
    expect(dupPhone.status).toBe(409);

    // Login with phone + password
    const loginPhone = await request(app).post("/api/auth/login").send({
      identifier: "+91 98765-43210",
      password: "StrongPassword123",
    });
    expect(loginPhone.status).toBe(200);
    expect(loginPhone.body.data.user.name).toBe("Aarav Sharma");

    // Login with email + password
    const loginEmail = await request(app).post("/api/auth/login").send({
      identifier: "AARAV@EXAMPLE.COM",
      password: "StrongPassword123",
    });
    expect(loginEmail.status).toBe(200);

    // Invalid credentials rejected
    const badLogin = await request(app).post("/api/auth/login").send({
      identifier: "+919876543210",
      password: "WrongPassword!",
    });
    expect(badLogin.status).toBe(401);

    // Second customer has isolated cart/profile
    const reg2 = await request(app).post("/api/auth/register").send({
      name: "Diya Nair",
      phone: "9988776655",
      password: "AnotherPassword123",
      address: "22 Marine Drive, Mumbai",
      city: "Mumbai",
      allergiesSkipped: false,
      allergens: ["Peanut"],
    });
    expect(reg2.status).toBe(201);
    expect(reg2.body.data.user.allergiesUnknown).toBe(false);
    expect(reg2.body.data.user.allergens).toEqual(["peanut"]);

    // Customer 1 adds item; Customer 2 cart remains empty
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${loginPhone.body.data.token}`)
      .send({ dishId: "D0001", quantity: 1 });

    const cart2 = await request(app)
      .get("/api/cart")
      .set("Authorization", `Bearer ${reg2.body.data.token}`);
    expect(cart2.body.data.items).toEqual([]);
  });

  it("manages profile updates, 3-state allergy status, persistence across login, address CRUD, default sync, and cross-user isolation", async () => {
    // Unauthenticated access rejected
    expect((await request(app).get("/api/me")).status).toBe(401);
    expect((await request(app).get("/api/me/addresses")).status).toBe(401);

    const reg1 = await request(app).post("/api/auth/register").send({
      name: "Meera Rao",
      phone: "9112233445",
      password: "Password1234",
      address: "10 Church Street, Bengaluru",
      city: "Bengaluru",
      allergiesSkipped: true,
    });
    expect(reg1.status).toBe(201);
    const token1 = reg1.body.data.token as string;

    // Initial default address seeded from registration
    const initialAddrs = await request(app)
      .get("/api/me/addresses")
      .set("Authorization", `Bearer ${token1}`);
    expect(initialAddrs.status).toBe(200);
    expect(initialAddrs.body.data).toHaveLength(1);
    expect(initialAddrs.body.data[0].isDefault).toBe(true);

    // Update profile: name, diet, budget, explicit allergies -> allergiesUnknown becomes false
    const upd1 = await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token1}`)
      .send({
        name: "Meera K Rao",
        diet: "jain",
        budget: 750,
        allergens: ["Dairy"],
        allergiesSkipped: false,
      });
    expect(upd1.status).toBe(200);
    expect(upd1.body.data.name).toBe("Meera K Rao");
    expect(upd1.body.data.diet).toBe("jain");
    expect(upd1.body.data.budget).toBe(750);
    expect(upd1.body.data.allergens).toEqual(["dairy"]);
    expect(upd1.body.data.allergiesUnknown).toBe(false);

    // Confirmed no allergies (allergiesSkipped: false, allergens: []) != UNKNOWN
    const updNoAllergy = await request(app)
      .patch("/api/me")
      .set("Authorization", `Bearer ${token1}`)
      .send({ allergens: [], allergiesSkipped: false });
    expect(updNoAllergy.status).toBe(200);
    expect(updNoAllergy.body.data.allergens).toEqual([]);
    expect(updNoAllergy.body.data.allergiesUnknown).toBe(false);

    // Persistence verified after re-login
    const relogin = await request(app).post("/api/auth/login").send({
      identifier: "9112233445",
      password: "Password1234",
    });
    expect(relogin.status).toBe(200);
    expect(relogin.body.data.user.name).toBe("Meera K Rao");
    expect(relogin.body.data.user.budget).toBe(750);
    expect(relogin.body.data.user.allergiesUnknown).toBe(false);

    // Create second address & set as default -> syncs User.address & User.city
    const addAddr2 = await request(app)
      .post("/api/me/addresses")
      .set("Authorization", `Bearer ${token1}`)
      .send({
        label: "Office",
        addressLine: "45 Bandra Kurla Complex",
        city: "Mumbai",
        isDefault: true,
      });
    expect(addAddr2.status).toBe(201);
    const addr2Id = addAddr2.body.data.id as string;

    const meAfterDefault = await request(app)
      .get("/api/me")
      .set("Authorization", `Bearer ${token1}`);
    expect(meAfterDefault.body.data.address).toBe("45 Bandra Kurla Complex");
    expect(meAfterDefault.body.data.city).toBe("Mumbai");

    // Edit address
    const editAddr2 = await request(app)
      .patch(`/api/me/addresses/${addr2Id}`)
      .set("Authorization", `Bearer ${token1}`)
      .send({ label: "HQ Office", addressLine: "50 Bandra Kurla Complex" });
    expect(editAddr2.status).toBe(200);
    expect(editAddr2.body.data.label).toBe("HQ Office");

    // Cross-user isolation: User 2 cannot edit, set-default, or delete User 1's address
    const reg2 = await request(app).post("/api/auth/register").send({
      name: "Other User",
      phone: "9223344556",
      password: "Password1234",
      address: "99 Anna Salai, Chennai",
      city: "Chennai",
    });
    const token2 = reg2.body.data.token as string;
    expect(
      (
        await request(app)
          .patch(`/api/me/addresses/${addr2Id}`)
          .set("Authorization", `Bearer ${token2}`)
          .send({ label: "Hijacked" })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/me/addresses/${addr2Id}`)
          .set("Authorization", `Bearer ${token2}`)
      ).status
    ).toBe(404);

    // Delete default address promotes remaining address
    const delAddr2 = await request(app)
      .delete(`/api/me/addresses/${addr2Id}`)
      .set("Authorization", `Bearer ${token1}`);
    expect(delAddr2.status).toBe(200);
    const remaining = await request(app)
      .get("/api/me/addresses")
      .set("Authorization", `Bearer ${token1}`);
    expect(remaining.body.data).toHaveLength(1);
    expect(remaining.body.data[0].isDefault).toBe(true);
  });
});

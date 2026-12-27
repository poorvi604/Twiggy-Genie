import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import type { AppEnv } from "../src/config/env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "../../../data");

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const seedRestaurants: RawRestaurant[] = JSON.parse(
  readFileSync(path.join(DATA_DIR, "restaurants.json"), "utf8")
);
const seedDishes: RawDish[] = JSON.parse(
  readFileSync(path.join(DATA_DIR, "dishes.json"), "utf8")
);

export function createTestEnv(overrides?: Partial<AppEnv>): AppEnv {
  return {
    nodeEnv: "test",
    port: 0,
    internalServiceKey: "test-internal-service-key-123456",
    tokenSecret: "test-token-secret-1234567890",
    tokenTtlSeconds: 3600,
    corsOrigins: ["http://localhost:3000"],
    taxRatePercent: 0,
    deliveryChargeInr: 0,
    // Disabled by default in tests so suites are deterministic at any time of day;
    // is_open=false is ALWAYS enforced and overnight logic has dedicated checks.
    enforceOpenHours: false,
    ...overrides,
  };
}

function matchStringFilter(value: string, filter: unknown): boolean {
  if (typeof filter === "string") return value === filter;
  if (!filter || typeof filter !== "object") return true;
  const f = filter as { equals?: string; contains?: string; mode?: string };
  const insensitive = f.mode === "insensitive";
  const a = insensitive ? value.toLowerCase() : value;
  if (f.equals !== undefined) {
    const b = insensitive ? f.equals.toLowerCase() : f.equals;
    if (a !== b) return false;
  }
  if (f.contains !== undefined) {
    const b = insensitive ? f.contains.toLowerCase() : f.contains;
    if (!a.includes(b)) return false;
  }
  return true;
}

function matchNumberFilter(value: number, filter: unknown): boolean {
  if (typeof filter === "number") return value === filter;
  if (!filter || typeof filter !== "object") return true;
  const f = filter as { gte?: number; lte?: number };
  if (f.gte !== undefined && value < f.gte) return false;
  if (f.lte !== undefined && value > f.lte) return false;
  return true;
}

function matchRestaurantWhere(r: Record<string, any>, where: Record<string, any> = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "OR" && Array.isArray(v)) {
      if (!v.some((sub) => matchRestaurantWhere(r, sub))) return false;
      continue;
    }
    if (k === "id" || k === "name" || k === "city" || k === "cuisine") {
      if (!matchStringFilter(r[k], v)) return false;
    } else if (k === "isOpen") {
      if (r.isOpen !== v) return false;
    } else if (k === "rating" || k === "priceBand") {
      if (!matchNumberFilter(r[k], v)) return false;
    }
  }
  return true;
}

function matchDishWhere(
  d: Record<string, any>,
  restMap: Map<string, Record<string, any>>,
  where: Record<string, any> = {}
): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "restaurantId" && d.restaurantId !== v) return false;
    if (k === "name" && !matchStringFilter(d.name, v)) return false;
    if (k === "jainFriendly" && d.jainFriendly !== v) return false;
    if (k === "vegType") {
      if (typeof v === "string" && d.vegType !== v) return false;
      if (typeof v === "object" && v.in && !v.in.includes(d.vegType)) return false;
    }
    if (k === "price" || k === "spiceLevel" || k === "prepMinutes") {
      if (!matchNumberFilter(d[k], v)) return false;
    }
    if (k === "restaurant") {
      const rest = restMap.get(d.restaurantId);
      if (!rest || !matchRestaurantWhere(rest, v)) return false;
    }
  }
  return true;
}

function applyOrderBy<T extends Record<string, any>>(
  rows: T[],
  orderBy: Array<Record<string, "asc" | "desc">> | Record<string, "asc" | "desc"> | undefined
): T[] {
  if (!orderBy) return rows;
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      const [key, dir] = Object.entries(spec)[0]!;
      const av = a[key];
      const bv = b[key];
      if (av === bv) continue;
      const cmp =
        av instanceof Date && bv instanceof Date
          ? av.getTime() - bv.getTime()
          : typeof av === "string" && typeof bv === "string"
            ? av.localeCompare(bv)
            : (av as number) - (bv as number);
      return dir === "asc" ? cmp : -cmp;
    }
    return 0;
  });
}

/**
 * In-memory PrismaClient test double seeded with the REAL 120 restaurants and
 * REAL 3,000 dishes from data/*.json so Supertest suites run offline without
 * mutating Neon PostgreSQL.
 */
export function createInMemoryPrisma(): PrismaClient {
  const restaurants = seedRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));
  const restMap = new Map(restaurants.map((r) => [r.id, r]));

  const dishes = seedDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: [...d.allergens],
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));
  const dishMap = new Map(dishes.map((d) => [d.id, d]));

  const users = new Map<string, any>();
  const customerAddresses = new Map<string, any>();
  const carts = new Map<string, any>();
  const cartItems = new Map<string, any>();
  const orderPreviews = new Map<string, any>();
  const orders = new Map<string, any>();
  const orderItems: any[] = [];
  const orderStatusHistory: any[] = [];

  // Seed demo user matching prisma/seed.ts
  const demoId = "demo-user-1";
  users.set(demoId, {
    id: demoId,
    email: "demo@twiggy-genie.local",
    phone: null,
    passwordHash: null,
    name: "Demo User",
    city: null,
    diet: null,
    allergens: [],
    allergiesUnknown: true,
    budget: null,
    lat: null,
    lng: null,
    address: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  function hydrateCart(cart: any, include?: any) {
    if (!cart || !include) return cart ? { ...cart } : null;
    const out: any = { ...cart };
    if (include.restaurant) {
      out.restaurant = cart.restaurantId ? restMap.get(cart.restaurantId) ?? null : null;
    }
    if (include.items) {
      const items = [...cartItems.values()]
        .filter((i) => i.cartId === cart.id)
        .map((i) => ({
          ...i,
          ...(include.items.include?.dish ? { dish: dishMap.get(i.dishId) } : {}),
        }));
      out.items = applyOrderBy(items, include.items.orderBy);
    }
    return out;
  }

  function hydrateOrder(order: any, include?: any) {
    if (!order || !include) return order ? { ...order } : null;
    const out: any = { ...order };
    if (include.restaurant) out.restaurant = restMap.get(order.restaurantId);
    if (include.items) out.items = orderItems.filter((i) => i.orderId === order.id);
    if (include.statusHistory) {
      const hist = orderStatusHistory.filter((h) => h.orderId === order.id);
      out.statusHistory = applyOrderBy(hist, include.statusHistory.orderBy);
    }
    return out;
  }

  const client: any = {
    $queryRaw: async () => [{ "?column?": 1 }],
    $disconnect: async () => {},
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(client),
    restaurant: {
      count: async ({ where }: any = {}) =>
        restaurants.filter((r) => matchRestaurantWhere(r, where)).length,
      findMany: async ({ where, orderBy, skip = 0, take }: any = {}) => {
        const filtered = applyOrderBy(
          restaurants.filter((r) => matchRestaurantWhere(r, where)),
          orderBy
        );
        return take !== undefined ? filtered.slice(skip, skip + take) : filtered.slice(skip);
      },
      findUnique: async ({ where }: any) => restMap.get(where.id) ?? null,
    },
    dish: {
      findMany: async ({ where, orderBy, include }: any = {}) => {
        const filtered = applyOrderBy(
          dishes.filter((d) => matchDishWhere(d, restMap, where)),
          orderBy
        );
        if (include?.restaurant) {
          return filtered.map((d) => ({ ...d, restaurant: restMap.get(d.restaurantId) }));
        }
        return filtered;
      },
      findUnique: async ({ where, include }: any) => {
        const d = dishMap.get(where.id);
        if (!d) return null;
        return include?.restaurant ? { ...d, restaurant: restMap.get(d.restaurantId) } : { ...d };
      },
    },
    user: {
      create: async ({ data }: any) => {
        const now = new Date();
        const user = {
          id: `u_${randomUUID()}`,
          email: data.email,
          phone: data.phone ?? null,
          passwordHash: data.passwordHash ?? null,
          name: data.name,
          city: data.city ?? null,
          diet: data.diet ?? null,
          allergens: data.allergens ?? [],
          allergiesUnknown: data.allergiesUnknown ?? true,
          budget: data.budget ?? null,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          address: data.address ?? null,
          createdAt: now,
          updatedAt: now,
        };
        users.set(user.id, user);
        return { ...user };
      },
      findUnique: async ({ where }: any) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) return [...users.values()].find((u) => u.email === where.email) ?? null;
        if (where.phone) return [...users.values()].find((u) => u.phone === where.phone) ?? null;
        return null;
      },
      update: async ({ where, data }: any) => {
        const user = users.get(where.id);
        if (!user) throw new Error("User not found");
        const updated = { ...user, ...data, updatedAt: new Date() };
        users.set(user.id, updated);
        return { ...updated };
      },
    },
    customerAddress: {
      count: async ({ where }: any = {}) =>
        [...customerAddresses.values()].filter((a) => !where?.userId || a.userId === where.userId).length,
      findMany: async ({ where, orderBy }: any = {}) => {
        const rows = [...customerAddresses.values()].filter(
          (a) => !where?.userId || a.userId === where.userId
        );
        return applyOrderBy(rows, orderBy);
      },
      findFirst: async ({ where, orderBy }: any = {}) => {
        let rows = [...customerAddresses.values()].filter((a) => {
          if (where?.id && a.id !== where.id) return false;
          if (where?.userId && a.userId !== where.userId) return false;
          return true;
        });
        rows = applyOrderBy(rows, orderBy);
        return rows[0] ? { ...rows[0] } : null;
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const addr = {
          id: `addr_${randomUUID()}`,
          userId: data.userId,
          label: data.label ?? "Home",
          addressLine: data.addressLine,
          city: data.city,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          isDefault: Boolean(data.isDefault),
          createdAt: now,
          updatedAt: now,
        };
        customerAddresses.set(addr.id, addr);
        return { ...addr };
      },
      update: async ({ where, data }: any) => {
        const addr = customerAddresses.get(where.id);
        if (!addr) throw new Error("Address not found");
        const updated = { ...addr, ...data, updatedAt: new Date() };
        customerAddresses.set(addr.id, updated);
        return { ...updated };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, addr] of customerAddresses.entries()) {
          if (where?.userId && addr.userId !== where.userId) continue;
          if (where?.isDefault !== undefined && addr.isDefault !== where.isDefault) continue;
          customerAddresses.set(id, { ...addr, ...data, updatedAt: new Date() });
          count++;
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        const addr = customerAddresses.get(where.id);
        if (!addr) throw new Error("Address not found");
        customerAddresses.delete(where.id);
        return { ...addr };
      },
    },
    cart: {
      findUnique: async ({ where, include }: any) => {
        const cart = where.id
          ? carts.get(where.id)
          : [...carts.values()].find((c) => c.userId === where.userId);
        return hydrateCart(cart, include);
      },
      create: async ({ data, include }: any) => {
        const cart = {
          id: `c_${randomUUID()}`,
          userId: data.userId,
          restaurantId: data.restaurantId ?? null,
          version: 1,
          updatedAt: new Date(),
        };
        carts.set(cart.id, cart);
        return hydrateCart(cart, include);
      },
      update: async ({ where, data }: any) => {
        const cart = carts.get(where.id);
        if (!cart) throw new Error("Cart not found");
        const updated = {
          ...cart,
          ...(data.restaurantId !== undefined ? { restaurantId: data.restaurantId } : {}),
          version: data.version?.increment ? cart.version + data.version.increment : cart.version,
          updatedAt: new Date(),
        };
        carts.set(cart.id, updated);
        return { ...updated };
      },
    },
    cartItem: {
      findUnique: async ({ where }: any) => {
        if (where.cartId_dishId) {
          return (
            [...cartItems.values()].find(
              (i) => i.cartId === where.cartId_dishId.cartId && i.dishId === where.cartId_dishId.dishId
            ) ?? null
          );
        }
        return cartItems.get(where.id) ?? null;
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const item = {
          id: `ci_${randomUUID()}`,
          cartId: data.cartId,
          dishId: data.dishId,
          quantity: data.quantity,
          createdAt: now,
          updatedAt: now,
        };
        cartItems.set(item.id, item);
        return { ...item };
      },
      update: async ({ where, data }: any) => {
        const item = cartItems.get(where.id);
        if (!item) throw new Error("CartItem not found");
        const updated = { ...item, ...data, updatedAt: new Date() };
        cartItems.set(item.id, updated);
        return { ...updated };
      },
      delete: async ({ where }: any) => {
        const item = cartItems.get(where.id);
        cartItems.delete(where.id);
        return item;
      },
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (const [id, item] of cartItems.entries()) {
          if (!where?.cartId || item.cartId === where.cartId) {
            cartItems.delete(id);
            count++;
          }
        }
        return { count };
      },
      count: async ({ where }: any) =>
        [...cartItems.values()].filter((i) => !where?.cartId || i.cartId === where.cartId).length,
    },
    orderPreview: {
      create: async ({ data }: any) => {
        const preview = {
          id: `pv_${randomUUID()}`,
          ...data,
          consumedAt: null,
          createdAt: new Date(),
        };
        orderPreviews.set(preview.id, preview);
        return { ...preview };
      },
      findUnique: async ({ where }: any) => {
        const p = orderPreviews.get(where.id);
        return p ? { ...p } : null;
      },
      update: async ({ where, data }: any) => {
        const p = orderPreviews.get(where.id);
        if (!p) throw new Error("OrderPreview not found");
        const updated = { ...p, ...data };
        orderPreviews.set(p.id, updated);
        return { ...updated };
      },
    },
    order: {
      create: async ({ data, include }: any) => {
        const now = new Date();
        const order = {
          id: `ord_${randomUUID()}`,
          userId: data.userId,
          restaurantId: data.restaurantId,
          status: data.status ?? "PLACED",
          subtotal: data.subtotal,
          total: data.total,
          etaMinutes: data.etaMinutes ?? null,
          deliveryAddress: data.deliveryAddress,
          deliveryLat: data.deliveryLat ?? null,
          deliveryLng: data.deliveryLng ?? null,
          placedAt: now,
          cancelledAt: null,
          updatedAt: now,
        };
        orders.set(order.id, order);
        if (data.items?.create) {
          for (const item of data.items.create) {
            orderItems.push({ id: `oi_${randomUUID()}`, orderId: order.id, ...item });
          }
        }
        if (data.statusHistory?.create) {
          orderStatusHistory.push({
            id: `oh_${randomUUID()}`,
            orderId: order.id,
            createdAt: now,
            ...data.statusHistory.create,
          });
        }
        return hydrateOrder(order, include);
      },
      findMany: async ({ where, orderBy, include }: any = {}) => {
        const list = [...orders.values()].filter((o) => !where?.userId || o.userId === where.userId);
        return applyOrderBy(list, orderBy).map((o) => hydrateOrder(o, include));
      },
      findUnique: async ({ where, include }: any) => {
        const o = orders.get(where.id);
        return hydrateOrder(o, include);
      },
      update: async ({ where, data, include }: any) => {
        const o = orders.get(where.id);
        if (!o) throw new Error("Order not found");
        const updated = { ...o, ...data, updatedAt: new Date() };
        orders.set(o.id, updated);
        return hydrateOrder(updated, include);
      },
    },
    orderStatusHistory: {
      create: async ({ data }: any) => {
        const entry = {
          id: `oh_${randomUUID()}`,
          orderId: data.orderId,
          status: data.status,
          note: data.note ?? null,
          createdAt: new Date(Date.now() + orderStatusHistory.length),
        };
        orderStatusHistory.push(entry);
        return entry;
      },
    },
  };

  return client as PrismaClient;
}

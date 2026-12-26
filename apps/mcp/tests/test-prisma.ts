import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function matchStr(value: string, filter: unknown): boolean {
  if (typeof filter === "string") return value === filter;
  if (!filter || typeof filter !== "object") return true;
  const f = filter as { equals?: string; contains?: string; mode?: string };
  const ci = f.mode === "insensitive";
  const a = ci ? value.toLowerCase() : value;
  if (f.equals !== undefined && a !== (ci ? f.equals.toLowerCase() : f.equals)) return false;
  if (f.contains !== undefined && !a.includes(ci ? f.contains.toLowerCase() : f.contains)) return false;
  return true;
}

function matchNum(value: number, filter: unknown): boolean {
  if (typeof filter === "number") return value === filter;
  if (!filter || typeof filter !== "object") return true;
  const f = filter as { gte?: number; lte?: number };
  if (f.gte !== undefined && value < f.gte) return false;
  if (f.lte !== undefined && value > f.lte) return false;
  return true;
}

function matchRestaurant(r: Record<string, any>, where: Record<string, any> = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "OR" && Array.isArray(v)) {
      if (!v.some((sub) => matchRestaurant(r, sub))) return false;
    } else if (["id", "name", "city", "cuisine"].includes(k)) {
      if (!matchStr(r[k], v)) return false;
    } else if (k === "isOpen" && r.isOpen !== v) return false;
    else if ((k === "rating" || k === "priceBand") && !matchNum(r[k], v)) return false;
  }
  return true;
}

function matchDish(d: Record<string, any>, restMap: Map<string, any>, where: Record<string, any> = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "restaurantId" && d.restaurantId !== v) return false;
    if (k === "name" && !matchStr(d.name, v)) return false;
    if (k === "jainFriendly" && d.jainFriendly !== v) return false;
    if (k === "vegType") {
      if (typeof v === "string" && d.vegType !== v) return false;
      if (typeof v === "object" && v.in && !v.in.includes(d.vegType)) return false;
    }
    if ((k === "price" || k === "spiceLevel" || k === "prepMinutes") && !matchNum(d[k], v)) return false;
    if (k === "restaurant") {
      const rest = restMap.get(d.restaurantId);
      if (!rest || !matchRestaurant(rest, v)) return false;
    }
  }
  return true;
}

function sortRows<T extends Record<string, any>>(rows: T[], orderBy: any): T[] {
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
 * In-memory PrismaClient double backed by the REAL 120 restaurants and
 * REAL 3,000 dishes from data/*.json for isolated end-to-end MCP testing.
 */
export function createInMemoryPrisma(): any {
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
  const carts = new Map<string, any>();
  const cartItems = new Map<string, any>();
  const previews = new Map<string, any>();
  const orders = new Map<string, any>();
  const orderItems: any[] = [];
  const history: any[] = [];

  const hydrateCart = (cart: any, include?: any) => {
    if (!cart || !include) return cart ? { ...cart } : null;
    const out: any = { ...cart };
    if (include.restaurant) out.restaurant = cart.restaurantId ? restMap.get(cart.restaurantId) ?? null : null;
    if (include.items) {
      const items = [...cartItems.values()]
        .filter((i) => i.cartId === cart.id)
        .map((i) => ({ ...i, ...(include.items.include?.dish ? { dish: dishMap.get(i.dishId) } : {}) }));
      out.items = sortRows(items, include.items.orderBy);
    }
    return out;
  };

  const hydrateOrder = (order: any, include?: any) => {
    if (!order || !include) return order ? { ...order } : null;
    const out: any = { ...order };
    if (include.restaurant) out.restaurant = restMap.get(order.restaurantId);
    if (include.items) out.items = orderItems.filter((i) => i.orderId === order.id);
    if (include.statusHistory) {
      out.statusHistory = sortRows(
        history.filter((h) => h.orderId === order.id),
        include.statusHistory.orderBy
      );
    }
    return out;
  };

  const client: any = {
    $queryRaw: async () => [{ "?column?": 1 }],
    $disconnect: async () => {},
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(client),
    restaurant: {
      count: async ({ where }: any = {}) => restaurants.filter((r) => matchRestaurant(r, where)).length,
      findMany: async ({ where, orderBy, skip = 0, take }: any = {}) => {
        const res = sortRows(restaurants.filter((r) => matchRestaurant(r, where)), orderBy);
        return take !== undefined ? res.slice(skip, skip + take) : res.slice(skip);
      },
      findUnique: async ({ where }: any) => restMap.get(where.id) ?? null,
    },
    dish: {
      findMany: async ({ where, orderBy, include }: any = {}) => {
        const res = sortRows(dishes.filter((d) => matchDish(d, restMap, where)), orderBy);
        return include?.restaurant ? res.map((d) => ({ ...d, restaurant: restMap.get(d.restaurantId) })) : res;
      },
      findUnique: async ({ where, include }: any) => {
        const d = dishMap.get(where.id);
        if (!d) return null;
        return include?.restaurant ? { ...d, restaurant: restMap.get(d.restaurantId) } : { ...d };
      },
    },
    user: {
      create: async ({ data }: any) => {
        const user = {
          id: `u_${randomUUID()}`,
          email: data.email,
          name: data.name,
          city: data.city ?? null,
          diet: data.diet ?? null,
          allergens: data.allergens ?? [],
          budget: data.budget ?? null,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          address: data.address ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.set(user.id, user);
        return { ...user };
      },
      findUnique: async ({ where }: any) =>
        where.id ? users.get(where.id) ?? null : [...users.values()].find((u) => u.email === where.email) ?? null,
      update: async ({ where, data }: any) => {
        const u = users.get(where.id);
        const updated = { ...u, ...data, updatedAt: new Date() };
        users.set(where.id, updated);
        return { ...updated };
      },
    },
    cart: {
      findUnique: async ({ where, include }: any) => {
        const c = where.id ? carts.get(where.id) : [...carts.values()].find((x) => x.userId === where.userId);
        return hydrateCart(c, include);
      },
      create: async ({ data, include }: any) => {
        const c = { id: `c_${randomUUID()}`, userId: data.userId, restaurantId: data.restaurantId ?? null, version: 1, updatedAt: new Date() };
        carts.set(c.id, c);
        return hydrateCart(c, include);
      },
      update: async ({ where, data }: any) => {
        const c = carts.get(where.id);
        const updated = {
          ...c,
          ...(data.restaurantId !== undefined ? { restaurantId: data.restaurantId } : {}),
          version: data.version?.increment ? c.version + data.version.increment : c.version,
          updatedAt: new Date(),
        };
        carts.set(where.id, updated);
        return { ...updated };
      },
    },
    cartItem: {
      findUnique: async ({ where }: any) =>
        where.cartId_dishId
          ? [...cartItems.values()].find(
              (i) => i.cartId === where.cartId_dishId.cartId && i.dishId === where.cartId_dishId.dishId
            ) ?? null
          : cartItems.get(where.id) ?? null,
      create: async ({ data }: any) => {
        const item = { id: `ci_${randomUUID()}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        cartItems.set(item.id, item);
        return { ...item };
      },
      update: async ({ where, data }: any) => {
        const updated = { ...cartItems.get(where.id), ...data, updatedAt: new Date() };
        cartItems.set(where.id, updated);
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
        const p = { id: `pv_${randomUUID()}`, ...data, consumedAt: null, createdAt: new Date() };
        previews.set(p.id, p);
        return { ...p };
      },
      findUnique: async ({ where }: any) => (previews.get(where.id) ? { ...previews.get(where.id) } : null),
      update: async ({ where, data }: any) => {
        const updated = { ...previews.get(where.id), ...data };
        previews.set(where.id, updated);
        return { ...updated };
      },
    },
    order: {
      create: async ({ data, include }: any) => {
        const now = new Date();
        const o = {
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
        orders.set(o.id, o);
        for (const item of data.items?.create ?? []) {
          orderItems.push({ id: `oi_${randomUUID()}`, orderId: o.id, ...item });
        }
        if (data.statusHistory?.create) {
          history.push({ id: `oh_${randomUUID()}`, orderId: o.id, createdAt: now, ...data.statusHistory.create });
        }
        return hydrateOrder(o, include);
      },
      findMany: async ({ where, orderBy, include }: any = {}) =>
        sortRows(
          [...orders.values()].filter((o) => !where?.userId || o.userId === where.userId),
          orderBy
        ).map((o) => hydrateOrder(o, include)),
      findUnique: async ({ where, include }: any) => hydrateOrder(orders.get(where.id), include),
      update: async ({ where, data, include }: any) => {
        const updated = { ...orders.get(where.id), ...data, updatedAt: new Date() };
        orders.set(where.id, updated);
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
          createdAt: new Date(Date.now() + history.length),
        };
        history.push(entry);
        return entry;
      },
    },
  };

  return client;
}

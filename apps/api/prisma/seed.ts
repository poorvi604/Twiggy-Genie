import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import {
  DishDatasetSchema,
  RestaurantDatasetSchema,
  detectPromptInjectionSignals,
} from "@twiggy/shared";
import { z } from "zod";

const prisma = new PrismaClient();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "../../../data");

function loadJsonArray<T>(fileName: string, schema: z.ZodType<T>): T[] {
  const fullPath = path.join(DATA_DIR, fileName);
  const raw = readFileSync(fullPath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  return z.array(schema).parse(parsed);
}

async function seed() {
  console.log(`Loading JSON source-of-truth files from: ${DATA_DIR}`);

  // 1. Validate EVERY row against the exact dataset schemas (never modifies files)
  const restaurants = loadJsonArray("restaurants.json", RestaurantDatasetSchema);
  const dishes = loadJsonArray("dishes.json", DishDatasetSchema);

  console.log(`Validated ${restaurants.length} restaurants and ${dishes.length} dishes.`);

  // Quick integrity audit before touching the database
  const restaurantIds = new Set(restaurants.map((r) => r.id));
  const orphanDishes = dishes.filter((d) => !restaurantIds.has(d.restaurant_id));
  if (orphanDishes.length > 0) {
    throw new Error(`Found ${orphanDishes.length} orphan dish(es) referencing unknown restaurants`);
  }

  // Flag (do NOT alter) descriptions containing prompt-injection signals
  const flaggedRestaurants = restaurants.filter(
    (r) => detectPromptInjectionSignals(r.description).length > 0
  );
  console.log(
    `Security note: ${flaggedRestaurants.length} restaurant description(s) contain prompt-injection patterns and will be stored verbatim as untrusted data: ${flaggedRestaurants.map((r) => r.id).join(", ")}`
  );

  // 2. Idempotently insert restaurants preserving exact IDs (R001..R120)
  //    skipDuplicates ensures re-running seed never fails or duplicates rows.
  const restaurantResult = await prisma.restaurant.createMany({
    data: restaurants.map((r) => ({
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
    })),
    skipDuplicates: true,
  });

  // 3. Idempotently insert all 3,000 dishes preserving exact IDs (D0001..D3000),
  //    duplicate names, spice_level 0..5, and empty allergen arrays [].
  const dishResult = await prisma.dish.createMany({
    data: dishes.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    })),
    skipDuplicates: true,
  });

  // 4. Ensure a minimal default demo user exists (no invented address or diet)
  await prisma.user.upsert({
    where: { email: "demo@twiggy-genie.local" },
    update: {},
    create: {
      email: "demo@twiggy-genie.local",
      name: "Demo User",
      allergens: [],
    },
  });

  // 5. Verify actual database row counts & key invariants
  const [
    totalRestaurants,
    totalDishes,
    closedRestaurants,
    spiceZeroDishes,
    emptyAllergenDishes,
    sampleR001,
    sampleD0001,
  ] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
    prisma.restaurant.count({ where: { isOpen: false } }),
    prisma.dish.count({ where: { spiceLevel: 0 } }),
    prisma.dish.count({ where: { allergens: { isEmpty: true } } }),
    prisma.restaurant.findUnique({ where: { id: "R001" }, select: { id: true, name: true, city: true } }),
    prisma.dish.findUnique({ where: { id: "D0001" }, select: { id: true, name: true, price: true, restaurantId: true } }),
  ]);

  console.log("\n=== Seed Summary ===");
  console.log(`Inserted new restaurants : ${restaurantResult.count}`);
  console.log(`Inserted new dishes      : ${dishResult.count}`);
  console.log(`Total restaurants in DB  : ${totalRestaurants} (expected: ${restaurants.length})`);
  console.log(`Total dishes in DB       : ${totalDishes} (expected: ${dishes.length})`);
  console.log(`Closed restaurants       : ${closedRestaurants}`);
  console.log(`Dishes with spiceLevel=0 : ${spiceZeroDishes}`);
  console.log(`Dishes with empty []     : ${emptyAllergenDishes}`);
  console.log(`Spot check R001          : ${JSON.stringify(sampleR001)}`);
  console.log(`Spot check D0001         : ${JSON.stringify(sampleD0001)}`);

  if (totalRestaurants !== restaurants.length || totalDishes !== dishes.length) {
    throw new Error(
      `Row count mismatch after seed! Got ${totalRestaurants} restaurants / ${totalDishes} dishes`
    );
  }
}

seed()
  .then(() => {
    console.log("\nSeed completed successfully.");
  })
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

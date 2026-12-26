import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { PrismaClient } from "@prisma/client";
import type { AppEnv } from "./config/env.js";
import { createOptionalAuth, createRequireAuth } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requestLogger } from "./middleware/logger.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import { createAuthRouters } from "./modules/auth/auth.routes.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { CartController } from "./modules/carts/cart.controller.js";
import { createCartRouter } from "./modules/carts/cart.routes.js";
import { CartService } from "./modules/carts/cart.service.js";
import { createHealthRouter } from "./modules/health/health.routes.js";
import { OrderController } from "./modules/orders/order.controller.js";
import { createOrderRouter } from "./modules/orders/order.routes.js";
import { OrderService } from "./modules/orders/order.service.js";
import { RestaurantController } from "./modules/restaurants/restaurant.controller.js";
import { createCatalogRouters } from "./modules/restaurants/restaurant.routes.js";
import { RestaurantService } from "./modules/restaurants/restaurant.service.js";

/**
 * Express app factory (accepts PrismaClient + AppEnv so Supertest suites
 * can exercise the entire HTTP stack without hitting production Neon).
 */
export function createApp(prisma: PrismaClient, env: AppEnv): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "100kb" }));
  if (env.nodeEnv !== "test") {
    app.use(requestLogger);
  }

  // Auth middleware
  const requireAuth = createRequireAuth(prisma, env);
  const optionalAuth = createOptionalAuth(prisma, env);

  // Feature services & controllers
  const authService = new AuthService(prisma, env);
  const authController = new AuthController(authService);
  const { evalRouter, authRouter, meRouter } = createAuthRouters(authController, requireAuth);

  const restaurantService = new RestaurantService(prisma, env);
  const restaurantController = new RestaurantController(restaurantService);
  const { restaurantsRouter, dishesRouter } = createCatalogRouters(restaurantController, optionalAuth);

  const cartService = new CartService(prisma, env);
  const cartController = new CartController(cartService);

  const orderService = new OrderService(prisma, env);
  const orderController = new OrderController(orderService);

  // API Routes
  app.use("/api/health", createHealthRouter(prisma));
  app.use("/api/eval", evalRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/me", meRouter);
  app.use("/api/restaurants", restaurantsRouter);
  app.use("/api/dishes", dishesRouter);
  app.use("/api/cart", createCartRouter(cartController, requireAuth));
  app.use("/api/orders", createOrderRouter(orderController, requireAuth));

  // Error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

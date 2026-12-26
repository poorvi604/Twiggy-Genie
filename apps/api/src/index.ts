import "dotenv/config";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { prisma } from "./lib/prisma.js";

const env = loadEnv();
const app = createApp(prisma, env);

// Warm up the Neon connection once on startup so the first HTTP request
// doesn't pay cold-start latency or hit a stale socket.
void prisma
  .$connect()
  .then(() => {
    console.log("Connected to PostgreSQL database.");
  })
  .catch(() => {
    console.warn("Initial database warm-up failed; Prisma will reconnect on the first request.");
  });

const HOST = "0.0.0.0";

const server = app.listen(env.port, HOST, () => {
  console.log(`Twiggy Commerce API listening on http://${HOST}:${env.port}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down Twiggy Commerce API...`);
  server.close(() => {
    void prisma.$disconnect().then(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

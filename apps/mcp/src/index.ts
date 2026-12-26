import "dotenv/config";
import { createMcpApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const { app, closeAllSessions } = createMcpApp(env);

const HOST = "0.0.0.0";

const server = app.listen(env.port, HOST, () => {
  console.log(`Twiggy MCP Server listening on http://${HOST}:${env.port}/mcp`);
  console.log(`Forwarding tool calls to Commerce API at ${env.commerceApiUrl}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down Twiggy MCP Server...`);
  void closeAllSessions().finally(() => {
    server.close(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
